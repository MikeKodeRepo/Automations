"use client";

import { useState } from 'react';
import { X, User, Mail, Lock, Loader2, CheckCircle, AlertCircle } from 'lucide-react';

interface AuthModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSignUp: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
    onSignIn: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
    onResetPassword: (email: string) => Promise<{ success: boolean; error?: string }>;
}

export default function AuthModal({ isOpen, onClose, onSignUp, onSignIn, onResetPassword }: AuthModalProps) {
    const [tab, setTab] = useState<'signin' | 'signup' | 'reset'>('signin');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);

    if (!isOpen) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setSuccess(null);

        if (tab === 'reset') {
            if (!email.trim()) { setError('Please enter your email'); return; }
            setLoading(true);
            const result = await onResetPassword(email);
            setLoading(false);
            if (result.success) {
                setSuccess('Password reset email sent. Check your inbox.');
            } else {
                setError(result.error || 'Failed to send reset email');
            }
            return;
        }

        if (!email.trim() || !password.trim()) {
            setError('Please fill in all fields');
            return;
        }

        if (tab === 'signup') {
            if (password.length < 6) { setError('Password must be at least 6 characters'); return; }
            if (password !== confirmPassword) { setError('Passwords do not match'); return; }
            setLoading(true);
            const result = await onSignUp(email, password);
            setLoading(false);
            if (result.success) {
                setSuccess('Account created! Check your email to confirm, then sign in.');
                setTab('signin');
            } else {
                setError(result.error || 'Failed to create account');
            }
        } else {
            setLoading(true);
            const result = await onSignIn(email, password);
            setLoading(false);
            if (result.success) {
                setSuccess('Signed in successfully!');
                setTimeout(() => onClose(), 1000);
            } else {
                setError(result.error || 'Invalid email or password');
            }
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-white/10 rounded-2xl w-full max-w-md mx-4 shadow-2xl">
                {/* Header */}
                <div className="flex items-center justify-between p-6 border-b border-zinc-200 dark:border-white/10">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-indigo-600/20 rounded-lg">
                            <User className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                        </div>
                        <h2 className="text-xl font-bold text-zinc-900 dark:text-white">
                            {tab === 'reset' ? 'Reset Password' : 'Account'}
                        </h2>
                    </div>
                    <button onClick={onClose} className="p-2 hover:bg-zinc-100 dark:hover:bg-white/10 rounded-lg transition-colors">
                        <X className="w-5 h-5 text-zinc-500 dark:text-zinc-400" />
                    </button>
                </div>

                {/* Tabs */}
                {tab !== 'reset' && (
                    <div className="flex border-b border-zinc-200 dark:border-white/10">
                        <button
                            onClick={() => { setTab('signin'); setError(null); setSuccess(null); }}
                            className={`flex-1 py-3 text-sm font-bold transition-colors ${tab === 'signin'
                                ? 'text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600 dark:border-indigo-400'
                                : 'text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300'
                            }`}
                        >
                            Sign In
                        </button>
                        <button
                            onClick={() => { setTab('signup'); setError(null); setSuccess(null); }}
                            className={`flex-1 py-3 text-sm font-bold transition-colors ${tab === 'signup'
                                ? 'text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600 dark:border-indigo-400'
                                : 'text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300'
                            }`}
                        >
                            Sign Up
                        </button>
                    </div>
                )}

                {/* Form */}
                <form onSubmit={handleSubmit} className="p-6 space-y-4">
                    {/* Status messages */}
                    {error && (
                        <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/30 rounded-lg">
                            <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                            <span className="text-sm text-red-600 dark:text-red-400">{error}</span>
                        </div>
                    )}
                    {success && (
                        <div className="flex items-center gap-2 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-lg">
                            <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                            <span className="text-sm text-emerald-600 dark:text-emerald-400">{success}</span>
                        </div>
                    )}

                    {/* Email */}
                    <div>
                        <label className="block text-xs font-bold text-zinc-500 uppercase mb-1.5">Email</label>
                        <div className="relative">
                            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                            <input
                                type="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="your@email.com"
                                className="w-full pl-10 pr-4 py-2.5 bg-zinc-50 dark:bg-black/50 border border-zinc-200 dark:border-white/10 rounded-xl text-sm text-zinc-900 dark:text-zinc-200 placeholder:text-zinc-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/10 transition-all"
                            />
                        </div>
                    </div>

                    {/* Password (not shown for reset) */}
                    {tab !== 'reset' && (
                        <div>
                            <label className="block text-xs font-bold text-zinc-500 uppercase mb-1.5">Password</label>
                            <div className="relative">
                                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                                <input
                                    type="password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="••••••••"
                                    className="w-full pl-10 pr-4 py-2.5 bg-zinc-50 dark:bg-black/50 border border-zinc-200 dark:border-white/10 rounded-xl text-sm text-zinc-900 dark:text-zinc-200 placeholder:text-zinc-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/10 transition-all"
                                />
                            </div>
                        </div>
                    )}

                    {/* Confirm password (signup only) */}
                    {tab === 'signup' && (
                        <div>
                            <label className="block text-xs font-bold text-zinc-500 uppercase mb-1.5">Confirm Password</label>
                            <div className="relative">
                                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                                <input
                                    type="password"
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    placeholder="••••••••"
                                    className="w-full pl-10 pr-4 py-2.5 bg-zinc-50 dark:bg-black/50 border border-zinc-200 dark:border-white/10 rounded-xl text-sm text-zinc-900 dark:text-zinc-200 placeholder:text-zinc-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/10 transition-all"
                                />
                            </div>
                        </div>
                    )}

                    {/* Submit */}
                    <button
                        type="submit"
                        disabled={loading}
                        className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-600/50 text-white rounded-xl text-sm font-bold transition-all flex items-center justify-center gap-2"
                    >
                        {loading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                        ) : tab === 'signup' ? 'Create Account' : tab === 'reset' ? 'Send Reset Link' : 'Sign In'}
                    </button>

                    {/* Footer links */}
                    {tab === 'signin' && (
                        <button
                            type="button"
                            onClick={() => { setTab('reset'); setError(null); setSuccess(null); }}
                            className="w-full text-center text-xs text-zinc-400 hover:text-indigo-400 transition-colors"
                        >
                            Forgot your password?
                        </button>
                    )}
                    {tab === 'reset' && (
                        <button
                            type="button"
                            onClick={() => { setTab('signin'); setError(null); setSuccess(null); }}
                            className="w-full text-center text-xs text-zinc-400 hover:text-indigo-400 transition-colors"
                        >
                            Back to Sign In
                        </button>
                    )}

                    {/* Info text */}
                    <p className="text-xs text-zinc-400 text-center">
                        {tab === 'signup'
                            ? 'Your songs, themes, and settings will sync to the cloud automatically.'
                            : tab === 'signin'
                                ? 'Sign in to restore your songs and settings on this device.'
                                : 'We\'ll send a link to reset your password.'
                        }
                    </p>
                </form>
            </div>
        </div>
    );
}
