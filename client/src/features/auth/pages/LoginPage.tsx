import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { motion } from 'framer-motion';
import { useAuth } from '@/app/providers/AuthProvider';
import { SquircleIcon3D } from '@/shared/ui/SquircleIcon3D';
import { ThemeToggle } from '@/shared/ui/ThemeToggle';
import { Button } from '@/shared/ui/Button';
import {
  AlertCircle,
  Check,
  Clock,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  User,
} from 'lucide-react';
import { cn } from '@/shared/utils/cn';

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Vui lòng nhập tên đăng nhập'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

const WORKFLOW_STEPS = [
  { label: '1. Khởi tạo', status: 'done' as const },
  { label: '2. Gửi duyệt', status: 'done' as const },
  { label: '3. Phê duyệt', status: 'active' as const },
  { label: '✓ Hoàn tất', status: 'upcoming' as const },
];

export const LoginPage: React.FC = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const { login } = useAuth();
  const navigate = useNavigate();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: '',
      password: '',
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setApiError(null);

    try {
      await login({
        username: values.username,
        password: values.password,
      });
      navigate('/');
    } catch (err: any) {
      setApiError(err?.message || 'Đăng nhập không thành công. Vui lòng kiểm tra lại thông tin.');
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#EEF2F7] dark:bg-[#0B101B] transition-colors duration-200">
      {/* Left Column: Enterprise Dark 3D Showcase (50% on lg+) */}
      <section
        aria-label="Giới thiệu hệ thống FlowOps"
        className="hidden lg:flex lg:w-1/2 bg-[#080B12] relative overflow-hidden flex-col justify-between p-10 xl:p-14 text-white"
      >
        {/* Subtle dot grid */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(rgba(99, 102, 241, 0.16) 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />
        {/* Ambient glows */}
        <div
          aria-hidden="true"
          className="absolute -top-28 -left-24 w-96 h-96 rounded-full bg-indigo-600/20 blur-[120px] pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-32 -right-20 w-96 h-96 rounded-full bg-cyan-500/15 blur-[120px] pointer-events-none"
        />

        {/* Top Header */}
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <SquircleIcon3D
              icon={<ShieldCheck className="w-6 h-6" aria-hidden="true" />}
              tone="indigo"
              size="lg"
            />
            <div className="flex items-center gap-2.5">
              <span className="font-heading text-xl font-bold tracking-tight text-white">FlowOps</span>
              <span className="font-mono text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white/10 text-indigo-200 border border-white/15 shadow-inner">
                SRS 2.0 • Enterprise
              </span>
            </div>
          </div>
        </div>

        {/* Center Hero + 3D Perspective Live Workflow Monitor */}
        <div className="relative z-10 space-y-8 my-auto py-8 max-w-xl perspective-1000">
          <div className="space-y-4">
            <h2 className="font-heading text-3xl xl:text-4xl font-bold leading-tight tracking-tight text-white">
              Vận hành quy trình phê duyệt &amp; kiểm soát SLA chính xác tuyệt đối.
            </h2>
            <p className="text-sm xl:text-base text-slate-300 leading-relaxed">
              Quản lý trọn vẹn vòng đời hồ sơ, đối soát phiên bản revision và nhắc hạn xử lý theo mốc thời gian thực{' '}
              <span className="font-mono text-indigo-300 font-medium">UTC+7</span> trên toàn tổ chức.
            </p>
          </div>

          {/* 3D Perspective Glassmorphic Live Workflow Monitor Card */}
          <motion.div
            initial={{ opacity: 0, y: 16, rotateX: 4 }}
            animate={{ opacity: 1, y: 0, rotateX: 0 }}
            whileHover={{ y: -4, rotateX: 1.5, rotateY: -1.5 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-3xl bg-gradient-to-b from-white/[0.08] to-white/[0.03] backdrop-blur-xl border border-white/15 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_28px_64px_-16px_rgba(0,0,0,0.65),0_0_40px_-10px_rgba(79,70,229,0.28)] space-y-5 preserve-3d"
          >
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
              <span className="font-mono text-[11px] text-slate-300 bg-white/[0.06] px-2.5 py-1 rounded-lg border border-white/10">
                UTC+7 • Asia/Ho_Chi_Minh
              </span>
            </div>

            {/* 4-step 3D tactile workflow diagram */}
            <div className="grid grid-cols-4 gap-2.5">
              {WORKFLOW_STEPS.map((step) => (
                <div
                  key={step.label}
                  className={cn(
                    'rounded-xl px-2.5 py-2.5 text-center border text-[11px] font-semibold transition-all',
                    step.status === 'active'
                      ? 'bg-gradient-to-b from-indigo-500/40 to-indigo-600/25 border-indigo-400/70 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_10px_22px_-6px_rgba(99,102,241,0.55)] -translate-y-0.5'
                      : step.status === 'done'
                      ? 'bg-white/[0.07] border-white/15 text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                      : 'bg-white/[0.02] border-white/5 text-slate-400'
                  )}
                >
                  {step.label}
                </div>
              ))}
            </div>

            {/* 2 sample elevated request cards */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.06] border border-white/10 px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-100 truncate">
                    Cấp phát thiết bị hạ tầng IT
                  </p>
                  <p className="font-mono text-[11px] text-slate-400 mt-0.5">REQ-2026-084</p>
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/35 shrink-0">
                  <Check className="w-3 h-3" aria-hidden="true" />
                  Đã duyệt
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.06] border border-white/10 px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-100 truncate">
                    Thanh toán chi phí công tác
                  </p>
                  <p className="font-mono text-[11px] text-slate-400 mt-0.5">REQ-2026-089</p>
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/35 shrink-0">
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  Sắp hạn (2h)
                </span>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Left Footer */}
        <div className="relative z-10 flex items-center justify-between gap-4 pt-6 border-t border-white/10 text-xs text-slate-400">
          <span>Enterprise Workflow &amp; Incident Governance</span>
          <span className="font-mono text-[11px] px-2.5 py-1 rounded-md bg-white/[0.05] text-slate-300 border border-white/10">
            v2.0.0-release
          </span>
        </div>
      </section>

      {/* Right Column: 3D Tactile Login Form */}
      <main className="w-full lg:w-1/2 flex flex-col justify-between px-4 py-6 sm:px-10 sm:py-8 lg:px-14 xl:px-20 relative">
        {/* Top bar: Mobile logo + ThemeToggle */}
        <div className="flex items-center justify-between gap-2 pb-4">
          <div className="flex lg:hidden items-center gap-2.5">
            <SquircleIcon3D
              icon={<ShieldCheck className="w-4 h-4" aria-hidden="true" />}
              tone="indigo"
              size="sm"
            />
            <span className="font-heading text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              FlowOps
            </span>
          </div>
          <div className="hidden lg:block" />
          <div className="flex items-center gap-2">
            <span className="lg:hidden font-mono text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              SRS 2.0
            </span>
            <ThemeToggle />
          </div>
        </div>

        {/* Centered Elevated 3D Form Wrapper */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-md mx-auto my-auto surface-3d rounded-3xl p-6 sm:p-8"
        >
          {/* Form Header */}
          <div className="mb-7">
            <span className="inline-flex items-center font-mono text-[11px] font-semibold tracking-wider uppercase px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200/70 dark:bg-indigo-950/70 dark:text-indigo-300 dark:border-indigo-800/70">
              HỆ THỐNG QUẢN LÝ QUY TRÌNH &amp; PHÊ DUYỆT
            </span>
            <h1 className="font-heading text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-4 tracking-tight">
              Đăng nhập hệ thống
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5">
              Nhập thông tin tài khoản nội bộ để tiếp tục làm việc.
            </p>
          </div>

          {/* API Error Alert */}
          {apiError && (
            <div
              role="alert"
              className="mb-6 rounded-2xl border border-rose-200 bg-rose-50/95 text-rose-700 dark:bg-rose-950/50 dark:border-rose-800/70 dark:text-rose-200 px-4 py-3 text-sm flex items-start gap-2.5 shadow-sm"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="leading-relaxed">{apiError}</span>
            </div>
          )}

          {/* Login Form */}
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            {/* Username */}
            <div>
              <label
                htmlFor="login-username"
                className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1.5"
              >
                Tên đăng nhập
              </label>
              <div className="relative">
                <User
                  className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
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
                    'w-full pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl border bg-white/95 dark:bg-slate-900/90 inset-recessed transition-all focus:outline-none focus:border-indigo-500 dark:focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/15',
                    errors.username
                      ? 'border-rose-300 dark:border-rose-500/70 focus:border-rose-500 focus:ring-rose-500/15'
                      : 'border-slate-300/90 dark:border-slate-700'
                  )}
                  {...register('username')}
                />
              </div>
              {errors.username && (
                <p id="login-username-error" role="alert" className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">
                  {errors.username.message}
                </p>
              )}
            </div>

            {/* Password */}
            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1.5"
              >
                Mật khẩu
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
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
                    'w-full pl-10 pr-11 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl border bg-white/95 dark:bg-slate-900/90 inset-recessed transition-all focus:outline-none focus:border-indigo-500 dark:focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/15',
                    errors.password
                      ? 'border-rose-300 dark:border-rose-500/70 focus:border-rose-500 focus:ring-rose-500/15'
                      : 'border-slate-300/90 dark:border-slate-700'
                  )}
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.password && (
                <p id="login-password-error" role="alert" className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">
                  {errors.password.message}
                </p>
              )}
            </div>

            {/* Submit button */}
            <Button
              type="submit"
              isLoading={isSubmitting}
              className="w-full py-2.5"
            >
              {isSubmitting ? 'Đang xác thực bảo mật...' : 'Đăng nhập'}
            </Button>
          </form>
        </motion.div>

        {/* Right Footer */}
        <footer className="pt-6 text-center text-xs text-slate-500 dark:text-slate-400">
          Bảo mật bởi FlowOps IAM • Hỗ trợ:{' '}
          <span className="font-mono text-slate-600 dark:text-slate-300">support@flowops.internal</span>
        </footer>
      </main>
    </div>
  );
};
