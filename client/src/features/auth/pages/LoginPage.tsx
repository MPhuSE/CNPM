import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/app/providers/AuthProvider';
import {
  AlertCircle,
  Check,
  ClipboardCheck,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Shield,
  ShieldCheck,
  User,
} from 'lucide-react';
import { cn } from '@/shared/utils/cn';

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Vui lòng nhập tên đăng nhập'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu'),
  rememberMe: z.boolean().optional(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

interface DemoAccount {
  id: 'admin' | 'approver' | 'employee';
  title: string;
  subtitle: string;
  username: string;
  password: string;
  icon: React.ReactNode;
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    id: 'admin',
    title: 'Admin',
    subtitle: 'Quản trị',
    username: 'admin',
    password: 'admin123',
    icon: <Shield className="w-4 h-4 shrink-0" aria-hidden="true" />,
  },
  {
    id: 'approver',
    title: 'Approver',
    subtitle: 'Phê duyệt',
    username: 'approver',
    password: 'approver123',
    icon: <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />,
  },
  {
    id: 'employee',
    title: 'Employee',
    subtitle: 'Nhân viên',
    username: 'employee',
    password: 'employee123',
    icon: <User className="w-4 h-4 shrink-0" aria-hidden="true" />,
  },
];

const WORKFLOW_STEPS = [
  { label: '1. Khởi tạo', status: 'done' as const },
  { label: '2. Gửi duyệt', status: 'done' as const },
  { label: '3. Phê duyệt', status: 'active' as const },
  { label: '✓ Hoàn tất', status: 'upcoming' as const },
];

export const LoginPage: React.FC = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: 'admin',
      password: 'admin123',
      rememberMe: false,
    },
  });

  const currentUsername = watch('username');
  const currentPassword = watch('password');
  const busy = isPending || isSubmitting;

  const onSubmit = async (values: LoginFormValues) => {
    setApiError(null);
    setIsPending(true);

    try {
      await login({
        username: values.username,
        password: values.password,
      });
      navigate('/');
    } catch (err: any) {
      setApiError(err?.message || 'Đăng nhập không thành công. Vui lòng kiểm tra lại thông tin.');
    } finally {
      setIsPending(false);
    }
  };

  const handleQuickFill = (account: DemoAccount) => {
    setApiError(null);
    setValue('username', account.username, { shouldValidate: true, shouldDirty: true });
    setValue('password', account.password, { shouldValidate: true, shouldDirty: true });
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-white">
      {/* Left Column: Enterprise Dark Showcase (50% on lg+) */}
      <section
        aria-label="Giới thiệu hệ thống FlowOps"
        className="hidden lg:flex lg:w-1/2 bg-[#080B11] relative overflow-hidden flex-col justify-between p-10 xl:p-14 text-white"
      >
        {/* Subtle dot grid */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(rgba(59, 130, 246, 0.12) 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />
        {/* Ambient glows */}
        <div
          aria-hidden="true"
          className="absolute -top-28 -left-24 w-96 h-96 rounded-full bg-indigo-600/15 blur-[120px] pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-32 -right-20 w-96 h-96 rounded-full bg-cyan-500/10 blur-[120px] pointer-events-none"
        />

        {/* Top Header */}
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-indigo-500/30 ring-1 ring-white/15">
              <ShieldCheck className="w-6 h-6 text-white" aria-hidden="true" />
            </div>
            <div className="flex items-center gap-2.5">
              <span className="font-heading text-xl font-bold tracking-tight text-white">FlowOps</span>
              <span className="font-mono text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white/10 text-indigo-200 border border-white/10">
                SRS 2.0 • Enterprise
              </span>
            </div>
          </div>
        </div>

        {/* Center Hero + Live Workflow Monitor */}
        <div className="relative z-10 space-y-8 my-auto py-8 max-w-xl">
          <div className="space-y-4">
            <h2 className="font-heading text-3xl xl:text-4xl font-bold leading-tight tracking-tight text-white">
              Vận hành quy trình phê duyệt &amp; kiểm soát SLA chính xác tuyệt đối.
            </h2>
            <p className="text-sm xl:text-base text-slate-300 leading-relaxed">
              Quản lý trọn vẹn vòng đời hồ sơ, đối soát phiên bản revision và nhắc hạn xử lý theo mốc thời gian thực{' '}
              <span className="font-mono text-indigo-300 font-medium">UTC+7</span> trên toàn tổ chức.
            </p>
          </div>

          {/* Glassmorphic Live Workflow Monitor Card */}
          <div className="rounded-2xl bg-white/[0.04] backdrop-blur-xl border border-white/10 p-5 shadow-2xl space-y-5">
            {/* Monitor status bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-white/10">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-pulse absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
                </span>
                <span className="font-mono text-[11px] font-semibold tracking-wider text-slate-200 uppercase">
                  LIVE WORKFLOW MONITOR
                </span>
              </div>
              <span className="font-mono text-[11px] text-slate-400 bg-white/[0.05] px-2.5 py-1 rounded-md border border-white/10">
                UTC+7 • Asia/Ho_Chi_Minh
              </span>
            </div>

            {/* 4-step visual workflow diagram */}
            <div className="grid grid-cols-4 gap-2">
              {WORKFLOW_STEPS.map((step) => (
                <div
                  key={step.label}
                  className={cn(
                    'rounded-xl px-2.5 py-2 text-center border text-[11px] font-medium transition-colors',
                    step.status === 'active'
                      ? 'bg-indigo-500/25 border-indigo-400/60 text-indigo-100 shadow-lg shadow-indigo-500/20 ring-1 ring-indigo-400/30'
                      : step.status === 'done'
                      ? 'bg-white/[0.05] border-white/10 text-slate-200'
                      : 'bg-white/[0.02] border-white/5 text-slate-400'
                  )}
                >
                  {step.label}
                </div>
              ))}
            </div>

            {/* 2 sample request cards */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] border border-white/10 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-100 truncate">
                    Cấp phát thiết bị hạ tầng IT
                  </p>
                  <p className="font-mono text-[11px] text-slate-400 mt-0.5">REQ-2026-084</p>
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                  <Check className="w-3 h-3" aria-hidden="true" />
                  Đã duyệt
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] border border-white/10 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-100 truncate">
                    Thanh toán chi phí công tác
                  </p>
                  <p className="font-mono text-[11px] text-slate-400 mt-0.5">REQ-2026-089</p>
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  Sắp hạn (2h)
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Left Footer */}
        <div className="relative z-10 flex items-center justify-between gap-4 pt-6 border-t border-white/10 text-xs text-slate-400">
          <span>Enterprise Workflow &amp; Incident Governance</span>
          <span className="font-mono text-[11px] px-2.5 py-1 rounded-md bg-white/[0.05] text-slate-300 border border-white/10">
            v2.0.0-release
          </span>
        </div>
      </section>

      {/* Right Column: Login Form (100% on mobile/tablet, 50% on lg+) */}
      <main className="w-full lg:w-1/2 bg-white flex flex-col justify-between px-4 py-6 sm:px-10 sm:py-10 lg:px-14 xl:px-20">
        {/* Compact Logo on mobile & tablet (< lg) */}
        <div className="flex lg:hidden items-center justify-between gap-2 pb-6">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-600 flex items-center justify-center shadow-md shadow-indigo-500/25">
              <ShieldCheck className="w-5 h-5 text-white" aria-hidden="true" />
            </div>
            <span className="font-heading text-lg font-bold tracking-tight text-slate-900">
              FlowOps
            </span>
          </div>
          <span className="font-mono text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
            SRS 2.0
          </span>
        </div>

        {/* Centered Form Wrapper */}
        <div className="w-full max-w-md mx-auto my-auto py-2 sm:py-6">
          {/* Form Header */}
          <div className="mb-7">
            <span className="inline-flex items-center font-mono text-[11px] font-semibold tracking-wider uppercase px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100">
              HỆ THỐNG QUẢN LÝ QUY TRÌNH &amp; PHÊ DUYỆT
            </span>
            <h1 className="font-heading text-2xl sm:text-3xl font-bold text-slate-900 mt-4 tracking-tight">
              Đăng nhập hệ thống
            </h1>
            <p className="text-sm text-slate-500 mt-1.5">
              Nhập thông tin tài khoản nội bộ để tiếp tục làm việc.
            </p>
          </div>

          {/* API Error Alert */}
          {apiError && (
            <div
              role="alert"
              className="mb-6 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 px-4 py-3 text-sm flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="leading-relaxed">{apiError}</span>
            </div>
          )}

          {/* Login Form */}
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            {/* Username */}
            <div>
              <label
                htmlFor="login-username"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Tên đăng nhập
              </label>
              <div className="relative">
                <User
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  aria-invalid={errors.username ? true : undefined}
                  aria-describedby={errors.username ? 'login-username-error' : undefined}
                  placeholder="Nhập tên đăng nhập..."
                  className={cn(
                    'w-full pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 rounded-xl border border-slate-200 bg-slate-50/50 transition-all focus:outline-none focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10',
                    errors.username && 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/10'
                  )}
                  {...register('username')}
                />
              </div>
              {errors.username && (
                <p id="login-username-error" role="alert" className="mt-1.5 text-xs text-rose-600">
                  {errors.username.message}
                </p>
              )}
            </div>

            {/* Password */}
            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Mật khẩu
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  aria-invalid={errors.password ? true : undefined}
                  aria-describedby={errors.password ? 'login-password-error' : undefined}
                  placeholder="Nhập mật khẩu..."
                  className={cn(
                    'w-full pl-10 pr-11 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 rounded-xl border border-slate-200 bg-slate-50/50 transition-all focus:outline-none focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10',
                    errors.password && 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/10'
                  )}
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.password && (
                <p id="login-password-error" role="alert" className="mt-1.5 text-xs text-rose-600">
                  {errors.password.message}
                </p>
              )}
            </div>

            {/* Remember me */}
            <div className="flex items-center justify-between pt-0.5">
              <label
                htmlFor="login-remember"
                className="inline-flex items-center gap-2 text-xs sm:text-sm text-slate-600 cursor-pointer select-none"
              >
                <input
                  id="login-remember"
                  type="checkbox"
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  {...register('rememberMe')}
                />
                <span>Ghi nhớ đăng nhập</span>
              </label>
            </div>

            {/* Submit button */}
            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm shadow-indigo-600/20 transition-colors focus:outline-none focus:ring-4 focus:ring-indigo-600/20 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Đang xác thực bảo mật...</span>
                </>
              ) : (
                <span>Đăng nhập hệ thống</span>
              )}
            </button>
          </form>

          {/* Quick Demo Switcher */}
          <div className="mt-7 pt-6 border-t border-slate-100">
            <p className="text-xs font-medium text-slate-500 mb-3">
              Điền nhanh tài khoản kiểm thử
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {DEMO_ACCOUNTS.map((account) => {
                const isSelected =
                  currentUsername === account.username && currentPassword === account.password;
                return (
                  <button
                    key={account.id}
                    type="button"
                    onClick={() => handleQuickFill(account)}
                    aria-pressed={isSelected}
                    className={cn(
                      'flex items-center sm:flex-col sm:items-start gap-2.5 sm:gap-1.5 p-3 rounded-xl border text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                      isSelected
                        ? 'border-indigo-600 bg-indigo-50/70 text-indigo-900 ring-2 ring-indigo-600/15'
                        : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:border-slate-300 hover:bg-slate-100/70'
                    )}
                  >
                    <span
                      className={cn(
                        'w-7 h-7 rounded-lg flex items-center justify-center shrink-0',
                        isSelected
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white text-slate-600 border border-slate-200'
                      )}
                    >
                      {account.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold leading-tight">
                        {account.title} - {account.subtitle}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 mt-0.5 truncate">
                        {account.username} / {account.password}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Footer */}
        <footer className="pt-6 text-center text-xs text-slate-400">
          Bảo mật bởi FlowOps IAM • Hỗ trợ:{' '}
          <span className="font-mono text-slate-500">support@flowops.internal</span>
        </footer>
      </main>
    </div>
  );
};
