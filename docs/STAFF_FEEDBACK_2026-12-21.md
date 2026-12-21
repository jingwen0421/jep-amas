# Staff feedback — 21 December 2026

## Staff workflow (English / 中文)

- **Classes → Student Daily Log / 课程 → 学员每日记录**: select a day and student. Enter arrival, lunch start/end, departure and makeup practice count (当天化妆次数), then Save. Entries may be updated during the day. Total makeups counts saved practice sessions across dates. Admin/super admin edit; owner views.
- **Customers → All Customers / 顾客 → 所有顾客**: the makeup activity shows completed customer makeup visits separately from non-cancelled bookings. Mark each completed service as completed. Open Bookings for the customer's history. Old visits absent from the system are not included; enter verified historical bookings separately. Customer matching remains phone/name based.
- **Stock / 库存**: Inventory (库存清单) groups products by use; Movement History (进出货记录) has separate, paginated filters for product and stock in/out. Click a product name to view its history. Edit Product (or Add Product) and set Stock Use (库存用途) to Teaching Supplies (教学用品), Samples (试用装), or Retail Products (销售产品). Existing stock is Unclassified (未分类) until staff classify it. If the same SKU is used in different categories, create separate product records and record transfers through stock movements.
- **Money → JEP Academy Sales / 财务 → JEP 学院销售**: choose a sheet tab, search, Sync Now to get the latest values. Open Google Sheet to edit. This is a one-way, read-only view; existing data is not copied into payment/CRM totals.

## Deployment checklist

1. Back up production database. Apply both new SQL migrations in staging first; verify with admin, owner, student and finance accounts.
2. Redeploy the `drive-sync` Edge Function after deploying its source. Enable Google Sheets API in the same Google Cloud project as the service account. In Settings → Google Drive, paste the actual JEP ACADEMY SALES Google Sheets URL, save, and share the sheet with the service account as Viewer. Do not commit credentials or private sheet data to Git.
3. Verify the attendance page, partial time entry, editing across dates, saved lifetime makeup totals, owner read-only access, customer completed counts, stock use filters and totals after >1,000 movements, and sales access/refresh under each role.
4. Validate the access-hardening migration with current signup, approval, role change, and password reset flows. Verify no inactive user can access data. This migration is targeted hardening, not a full RLS audit.
5. Run npm ci and npm run build. The GitHub workflow provides a build check, not end-to-end tests. Review the preview before merging/deploying.

The existing English/Chinese PDF screenshot guides are unchanged and should be updated once live screenshots are verified.
