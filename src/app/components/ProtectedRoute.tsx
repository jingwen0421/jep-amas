import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router';
import { canAccessPath } from '../utils/permissions';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../context/LanguageContext';

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { t } = useLanguage();
  const [role, setRole] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    let generation = 0;
    async function verify() {
      const attempt = ++generation;
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (authError || !auth.user) { if (alive && attempt === generation) setRole(null); return; }
        const { data: profile, error } = await supabase.from('users')
          .select('id, full_name, email, role, status').eq('auth_user_id', auth.user.id).maybeSingle();
        if (!alive || attempt !== generation) return;
        if (error || !profile || profile.status !== 'active') { setRole(null); return; }
        localStorage.setItem('userId', profile.id);
        localStorage.setItem('authUserId', auth.user.id);
        localStorage.setItem('userName', profile.full_name || '');
        localStorage.setItem('userEmail', profile.email || '');
        localStorage.setItem('userRole', profile.role);
        setRole(profile.role);
      } catch { if (alive && attempt === generation) setRole(null); }
    }
    verify();
    const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') { generation++; setRole(null); }
      else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        // Defer API calls until the Auth callback releases its lock.
        setTimeout(() => { if (alive) verify(); }, 0);
      }
    });
    return () => { alive = false; subscription.unsubscribe(); };
  }, []);
  if (role === undefined) return <div className="p-8 text-[#284342]">{t('auth.checking')}</div>;
  if (!role) return <Navigate to="/" replace />;
  if (!canAccessPath(role, location.pathname)) return <Navigate to="/app/access-denied" replace />;
  return <>{children}</>;
}
