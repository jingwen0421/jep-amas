import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Calendar, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { getCurrentUser } from '../../utils/session';
import { getCurrentStudentId } from '../../utils/studentAccess';
import { generateReceiptHtml } from '../../lib/receiptTemplate';
import { notify } from '../../services/unifiedNotificationService';
import {
  type InstallmentSchedule,
  fetchInstallmentsWithDetails,
  updatePaymentPlanStatus,
  formatPaymentMethod,
  formatCurrency,
} from '../../services/paymentsService';
import { SummaryCard } from '../../components/payments/SummaryCard';
import { InstallmentStatusBadge } from '../../components/payments/StatusBadges';
import { Modal, ModalHeader } from '../../components/payments/Modal';
import { useLanguage } from '../../context/LanguageContext';

export default function Installments() {
  const { t } = useLanguage();
  const [allInstallments, setAllInstallments] = useState<InstallmentSchedule[]>([]);
  // ?student=<id> (from Outstanding Balances) narrows the list to one student
  // and opens the payment form on their next unpaid installment.
  const [searchParams, setSearchParams] = useSearchParams();
  const studentFilter = searchParams.get('student');
  const installments = studentFilter
    ? allInstallments.filter((i) => i.studentId === studentFilter)
    : allInstallments;
  const [loading, setLoading] = useState(true);
  const [selectedInstallment, setSelectedInstallment] =
    useState<InstallmentSchedule | null>(null);

  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [referenceNo, setReferenceNo] = useState('');
  const [recording, setRecording] = useState(false);

  const currentUser = getCurrentUser();
  const isStudentView = currentUser.role === 'student';

  const canRecordPayment =
    currentUser.role === 'super_admin' ||
    currentUser.role === 'admin' ||
    currentUser.role === 'finance';

  useEffect(() => {
    fetchInstallments();
  }, []);

  async function fetchInstallments() {
    setLoading(true);

    let studentIdFilter: string | undefined;

    if (isStudentView) {
      const studentId = await getCurrentStudentId();

      if (!studentId) {
        setAllInstallments([]);
        setLoading(false);
        return;
      }

      studentIdFilter = studentId;
    }

    const { data } = await fetchInstallmentsWithDetails(studentIdFilter);
    setAllInstallments(data);
    setLoading(false);
  }

  const [autoOpened, setAutoOpened] = useState(false);
  useEffect(() => {
    if (loading || autoOpened || !studentFilter || !canRecordPayment) return;
    setAutoOpened(true);
    const nextDue = installments
      .filter((i) => i.status !== 'Paid')
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
    if (nextDue) setSelectedInstallment(nextDue);
  }, [loading, autoOpened, studentFilter, installments, canRecordPayment]);

  async function recordPayment() {
    if (!selectedInstallment) return;

    setRecording(true);

    const paidAt = new Date().toISOString();

    const { error: installmentError } = await supabase
      .from('installments')
      .update({
        status: 'paid',
        paid_date: paidAt,
        updated_at: paidAt,
      })
      .eq('id', selectedInstallment.id);

    if (installmentError) {
      setRecording(false);
      alert(t('payments.installments.errorUpdateInstallment', { message: installmentError.message }));
      return;
    }

    const { data: payment, error: paymentError } = await supabase
      // insert payment
      .from('payments')
      .insert({
        installment_id: selectedInstallment.id,
        student_id: selectedInstallment.studentId,
        amount_paid: selectedInstallment.amount,
        payment_method: paymentMethod,
        payment_reference: referenceNo || null,
        proof_url: null,
        paid_at: paidAt,
        recorded_by: currentUser.id || null,
      })
      .select('id')
      .single();

    if (paymentError) {
      setRecording(false);
      alert(t('payments.installments.errorPaymentRecordFailed', { message: paymentError.message }));
      return;
    }

    const receiptNumber = `JEP-RCP-${new Date().getFullYear()}-${Date.now()
      .toString()
      .slice(-6)}`;

    const { error: receiptError } = await supabase
      // receipt insert
      .from('receipts')
      .insert({
        payment_id: payment.id,
        receipt_number: receiptNumber,
        receipt_url: null,
        issued_at: paidAt,
      });

    if (receiptError) {
      setRecording(false);
      alert(t('payments.installments.errorReceiptFailed', { message: receiptError.message }));
      return;
    }

    await updatePaymentPlanStatus(selectedInstallment.paymentPlanId);

    await supabase.from('audit_logs').insert({
      user_id: currentUser.id || null,
      action: 'Payment Recorded',
      module: 'Payments',
      target_id: selectedInstallment.id,
      old_data: { status: selectedInstallment.status },
      new_data: {
        student: selectedInstallment.student,
        amount: selectedInstallment.amount,
        payment_method: paymentMethod,
        reference_no: referenceNo || null,
        receipt_number: receiptNumber,
      },
      created_at: paidAt,
    });

    const receiptHtml = generateReceiptHtml({
      id: '',
      paymentId: payment.id,
      receiptNumber,
      receiptUrl: '',
      student: selectedInstallment.student,
      course: selectedInstallment.course,
      amount: selectedInstallment.amount,
      paymentMethod: formatPaymentMethod(paymentMethod),
      paymentReference: referenceNo || '-',
      paidAt: paidAt.slice(0, 10),
      date: paidAt.slice(0, 10),
      issuedBy: 'Finance Staff',
      status: 'Issued',
    });

    notify({
      target: {
        userId: selectedInstallment.studentUserId,
        name: selectedInstallment.student,
        email: selectedInstallment.studentEmail,
        phone: selectedInstallment.studentPhone,
      },
      channels: ['in_app', 'email'],
      title: 'Payment Received',
      message: `We received your payment of ${formatCurrency(selectedInstallment.amount)} for ${selectedInstallment.course}. Receipt No: ${receiptNumber}.`,
      emailHtml: receiptHtml,
      type: 'receipt',
      priority: 'normal',
      relatedModule: 'Payments',
      relatedId: payment.id,
    }).catch((e) => console.error('Notification failed:', e));

    setRecording(false);
    setSelectedInstallment(null);
    setPaymentMethod('cash');
    setReferenceNo('');
    fetchInstallments();
  }

  const totalDue = installments
    .filter((i) => i.status !== 'Paid')
    .reduce((acc, i) => acc + i.amount, 0);

  const pendingCount = installments.filter((i) => i.status === 'Pending').length;
  const overdueCount = installments.filter((i) => i.status === 'Overdue').length;
  const paidCount = installments.filter((i) => i.status === 'Paid').length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl text-[#284342]">
          {isStudentView ? t('payments.installments.titleStudent') : t('payments.installments.title')}
        </h1>

        <p className="text-[#6b6b6b] mt-1">
          {isStudentView
            ? t('payments.installments.subtitleStudent')
            : t('payments.installments.subtitle')}
        </p>
      </div>

      {studentFilter && installments[0] && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[rgba(40,67,66,0.15)] bg-[#e9da95]/20 px-4 py-2 text-sm text-[#284342]">
          <span>{t('payments.installments.filteredFor', { name: installments[0].student })}</span>
          <button onClick={() => setSearchParams({})} className="underline hover:opacity-80">
            {t('payments.installments.showAll')}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <SummaryCard label={t('payments.installments.totalDue')} value={formatCurrency(totalDue)} valueColor="text-[#284342]" />
        <SummaryCard label={t('common.pending')} value={pendingCount.toString()} valueColor="text-yellow-700" />
        <SummaryCard label={t('payments.installments.overdue')} value={overdueCount.toString()} valueColor="text-red-700" />
        <SummaryCard label={t('payments.installments.paid')} value={paidCount.toString()} valueColor="text-green-700" />
      </div>

      <div className="bg-white rounded-xl border border-[rgba(40,67,66,0.1)] overflow-hidden">
        <div className="p-4 bg-[#f8f8f6] border-b border-[rgba(40,67,66,0.1)]">
          <h2 className="text-lg text-[#284342]">{t('payments.installments.scheduleHeading')}</h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-[#f8f8f6] border-b border-[rgba(40,67,66,0.1)]">
              <tr>
                {!isStudentView && (
                  <th className="px-6 py-4 text-left text-sm text-[#284342]">
                    {t('payments.installments.colStudent')}
                  </th>
                )}
                <th className="px-6 py-4 text-left text-sm text-[#284342]">{t('payments.installments.colCourse')}</th>
                <th className="px-6 py-4 text-left text-sm text-[#284342]">{t('payments.installments.colInstallment')}</th>
                <th className="px-6 py-4 text-left text-sm text-[#284342]">{t('payments.installments.colAmount')}</th>
                <th className="px-6 py-4 text-left text-sm text-[#284342]">{t('payments.installments.colDueDate')}</th>
                <th className="px-6 py-4 text-left text-sm text-[#284342]">{t('payments.installments.colPaidDate')}</th>
                <th className="px-6 py-4 text-left text-sm text-[#284342]">{t('payments.installments.colStatus')}</th>
                <th className="px-6 py-4 text-left text-sm text-[#284342]">{t('payments.installments.colActions')}</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[rgba(40,67,66,0.1)]">
              {loading && (
                <tr>
                  <td colSpan={isStudentView ? 7 : 8} className="px-6 py-8 text-center text-[#6b6b6b]">
                    {t('payments.installments.loading')}
                  </td>
                </tr>
              )}

              {!loading && installments.length === 0 && (
                <tr>
                  <td colSpan={isStudentView ? 7 : 8} className="px-6 py-8 text-center text-[#6b6b6b]">
                    {t('payments.installments.empty')}
                  </td>
                </tr>
              )}

              {!loading &&
                installments.map((inst) => (
                  <tr key={inst.id} className="hover:bg-[#f8f8f6] transition-colors">
                    {!isStudentView && (
                      <td className="px-6 py-4 text-sm text-[#284342]">
                        {inst.student}
                      </td>
                    )}
                    <td className="px-6 py-4 text-sm text-[#6b6b6b]">{inst.course}</td>
                    <td className="px-6 py-4 text-sm text-[#6b6b6b]">
                      {inst.installmentNumber}/{inst.totalInstallments}
                    </td>
                    <td className="px-6 py-4 text-sm text-[#284342]">
                      {formatCurrency(inst.amount)}
                    </td>
                    <td className="px-6 py-4 text-sm text-[#6b6b6b]">
                      <div className="flex items-center gap-2">
                        <Calendar size={14} />
                        {inst.dueDate}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-[#6b6b6b]">
                      {inst.paidDate ? (
                        <div className="flex items-center gap-2">
                          <CheckCircle2 size={14} className="text-green-700" />
                          {inst.paidDate}
                        </div>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <InstallmentStatusBadge status={inst.status} />
                    </td>
                    <td className="px-6 py-4">
                      {canRecordPayment && inst.status !== 'Paid' ? (
                        <button
                          onClick={() => setSelectedInstallment(inst)}
                          className="px-4 py-2 rounded-lg bg-[#284342] text-[#e9da95] hover:bg-[#1a2f2e] transition-colors text-sm"
                        >
                          {t('payments.installments.recordPayment')}
                        </button>
                      ) : inst.status === 'Paid' ? (
                        <span className="text-sm text-green-700">{t('common.completed')}</span>
                      ) : (
                        <span className="text-sm text-[#6b6b6b]">{t('payments.installments.pendingPayment')}</span>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      {selectedInstallment && canRecordPayment && (
        <Modal maxWidth="max-w-lg" onClose={() => setSelectedInstallment(null)}>
          <div className="p-6">
            <div className="mb-6">
              <ModalHeader title={t('payments.installments.recordPayment')} onClose={() => setSelectedInstallment(null)} />
            </div>

            <div className="space-y-4">
              <Info label={t('payments.installments.colStudent')} value={selectedInstallment.student} />
              <Info label={t('payments.installments.colCourse')} value={selectedInstallment.course} />
              <Info label={t('payments.installments.colAmount')} value={formatCurrency(selectedInstallment.amount)} />
              <Info label={t('payments.installments.colDueDate')} value={selectedInstallment.dueDate} />

              <div>
                <label className="block text-sm text-[#284342] mb-2">
                  {t('payments.installments.paymentMethod')}
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] bg-white focus:outline-none focus:ring-2 focus:ring-[#284342]"
                >
                  <option value="cash">{t('payments.installments.methodCash')}</option>
                  <option value="bank_transfer">{t('payments.installments.methodBankTransfer')}</option>
                  <option value="card">{t('payments.installments.methodCard')}</option>
                  <option value="ewallet">{t('payments.installments.methodEwallet')}</option>
                </select>
              </div>

              <div>
                <label className="block text-sm text-[#284342] mb-2">
                  {t('payments.installments.referenceNo')}
                </label>
                <input
                  type="text"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder={t('payments.installments.optional')}
                  className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] bg-white focus:outline-none focus:ring-2 focus:ring-[#284342]"
                />
              </div>
            </div>

            <div className="flex items-center gap-3 mt-6">
              <button
                onClick={() => setSelectedInstallment(null)}
                className="px-6 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6] transition-colors"
              >
                {t('common.cancel')}
              </button>

              <button
                onClick={recordPayment}
                disabled={recording}
                className="px-6 py-3 bg-[#284342] text-[#e9da95] rounded-lg hover:bg-[#1a2f2e] transition-colors disabled:opacity-60"
              >
                {recording ? t('payments.installments.recording') : t('payments.installments.confirmPayment')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-[#6b6b6b] mb-1">{label}</p>
      <p className="text-sm text-[#284342]">{value}</p>
    </div>
  );
}
