import { useState, type FormEvent } from 'react';

interface LoginFormProps {
  onLogin: (username: string, password: string) => void;
  error: string | null;
  isLoading: boolean;
}

export function LoginForm({ onLogin, error, isLoading }: LoginFormProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onLogin(username, password);
  };

  return (
    <div className="h-screen w-screen flex items-center justify-center bg-gradient-to-br from-primary/5 to-tertiary/5">
      <div className="w-full max-w-md p-8">
        <div className="bg-white rounded-2xl shadow-2xl p-8 md:p-12">
          <div className="text-center mb-8">
            <h1 className="text-3xl md:text-4xl font-black tracking-tight text-primary mb-2">
              CHRONO-BUZZ
            </h1>
            <p className="text-sm text-on-surface-variant uppercase tracking-widest">
              Admin Dashboard
            </p>
          </div>

          {error && (
            <div className="mb-4 p-3 bg-error-container text-error rounded-lg text-sm font-bold">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="username"
                className="block text-xs font-bold uppercase tracking-widest text-on-surface-variant mb-2"
              >
                Username
              </label>
              <input
                type="text"
                id="username"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={isLoading}
                className="w-full px-4 py-3 border-2 border-surface-container rounded-xl focus:outline-none focus:border-primary transition-all disabled:opacity-50"
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-xs font-bold uppercase tracking-widest text-on-surface-variant mb-2"
              >
                Password
              </label>
              <input
                type="password"
                id="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isLoading}
                className="w-full px-4 py-3 border-2 border-surface-container rounded-xl focus:outline-none focus:border-primary transition-all disabled:opacity-50"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-4 bg-primary text-on-primary font-black text-lg tracking-wider uppercase rounded-xl hover:opacity-95 transition-all active:scale-[0.98] shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoading ? 'Logging in...' : 'Login'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
