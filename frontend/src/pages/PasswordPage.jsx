import { useState, useContext } from 'react';
import { Eye, EyeOff, KeyRound, Check } from 'lucide-react';
import axios from 'axios';
import { AuthContext } from '../context/authContext';
import { apiBase } from '../api';
import { passwordError } from '../password.mjs';

function Secret({ name, label, value, onChange }) {
  const [shown, show] = useState(false);
  return (
    <div className="secret">
      <label htmlFor={'secret-' + name}>{label}</label>
      <div>
        <input
          name={name}
          id={'secret-' + name}
          type={shown ? 'text' : 'password'}
          autoComplete={name === 'currentPassword' ? 'current-password' : 'new-password'}
          value={value}
          required
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          aria-pressed={shown}
          aria-label={(shown ? 'Hide ' : 'Show ') + label.toLowerCase()}
          onClick={() => show(!shown)}
        >
          {shown ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  );
}
export default function PasswordPage() {
  const { user } = useContext(AuthContext);
  const [form, set] = useState({ currentPassword: '', password: '', confirm: '' }),
    [busy, save] = useState(false),
    [error, fail] = useState('');
  const { currentPassword, password, confirm } = form;
  const checks = [
    [Array.from(password).length >= 12 && !!password.trim(), 'At least 12 characters'],
    [password && new TextEncoder().encode(password).length <= 72, 'Up to 72 UTF-8 bytes'],
    [
      currentPassword && password && password !== currentPassword,
      'Different from your current password',
    ],
    [confirm && confirm === password, 'Both new passwords match'],
  ];
  async function submit(e) {
    e.preventDefault();
    const issue =
      passwordError(password) ||
      (currentPassword === password
        ? 'Choose a different password.'
        : confirm !== password
          ? 'The new passwords do not match.'
          : '');
    if (issue) {
      fail(issue);
      return;
    }
    save(true);
    try {
      await axios.post(apiBase + '/api/auth/password', { currentPassword, password });
      localStorage.removeItem('token');
      delete axios.defaults.headers.common.Authorization;
      sessionStorage.setItem('password-updated', '1');
      window.location.replace('/login');
    } catch (err) {
      fail(err.response?.data?.message || 'Could not change your password. Try again.');
      save(false);
    }
  }
  return (
    <section className="flow-page">
      <header className="flow-head">
        <div>
          <h1>{user.mustChangePassword ? 'Set your private password' : 'Change password'}</h1>
          <p>{user.email}</p>
        </div>
      </header>
      <div className="security-grid">
        <form className="flow-box" onSubmit={submit}>
          <input type="hidden" name="username" autoComplete="username" value={user.email} />
          {Object.entries({
            currentPassword: user.mustChangePassword ? 'Temporary password' : 'Current password',
            password: 'New password',
            confirm: 'Confirm new password',
          }).map(([name, label]) => (
            <Secret
              key={name}
              name={name}
              label={label}
              value={form[name]}
              onChange={(v) => {
                set({ ...form, [name]: v });
                fail('');
              }}
            />
          ))}
          <div className="action-bar">
            {error && (
              <span role="alert" className="text-danger me-auto">
                {error}
              </span>
            )}
            <button className="btn btn-primary" disabled={busy} type="submit">
              {busy ? 'Updating…' : 'Change password and sign out'}
            </button>
          </div>
        </form>
        <aside className="flow-box">
          <KeyRound size={24} />
          <h2>Password requirements</h2>
          {checks.map(([ok, text]) => (
            <p className={ok ? 'checked' : ''} key={text}>
              <Check size={16} />
              {text}
            </p>
          ))}
          <hr />
          <small>
            Spaces are allowed. Saving signs you out on all devices. Sign back in with your new password.
          </small>
        </aside>
      </div>
    </section>
  );
}
