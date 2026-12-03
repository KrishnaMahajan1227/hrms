import { useState, useContext } from 'react';
import { Link,useLocation } from 'react-router-dom';
import '../styles/access.css';
import { Container, Form, Button, Alert } from 'react-bootstrap';
import { AuthContext } from '../context/authContext';
import { motion as Motion } from 'framer-motion';
import '../styles/LoginPage.css';

const LoginPage = () => {
  const {state}=useLocation();
  const { login } = useContext(AuthContext);
  const [formData, setFormData] = useState({ email: state?.email || '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(formData.email, formData.password);
    } catch (err) {
      setError(err.response?.data?.message || err.response?.data?.errors?.[0]?.msg || (err.response ? 'Unable to sign in. Please try again.' : 'Cannot reach the HR server. Start the backend and try again.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="hr-login">
      {/* Background (neutral) */}
      <div className="hr-login__bg" />

      <Container className="hr-login__container">
        <Motion.div
          className="hr-login__card"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
        >
          {/* Header */}
          <Motion.div
            className="hr-login__header"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08, duration: 0.3 }}
          >
            <div className="hr-login__logo" aria-label="HR Suite">
              <span className="hr-login__logo-dot" aria-hidden />
              <span className="hr-login__logo-text">HR Suite</span>
            </div>
            <h2 className="hr-login__title">Sign in to your account</h2>
            <p className="hr-login__subtitle">Secure access to your HR dashboard</p>
          </Motion.div>

          {state?.message && <Alert variant="success" role="status">{state.message}</Alert>}
          {error && (
            <Motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
              <Alert className="hr-login__alert" variant="danger">
                {error}
              </Alert>
            </Motion.div>
          )}
          {loading && (
            <Alert className="hr-login__alert" variant="info">
              Loading...
            </Alert>
          )}

          {/* Form */}
          <Motion.div
            className="hr-login__form-wrap"
            initial={{ opacity: 0, scale: 0.99 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.28 }}
          >
            <Form onSubmit={handleSubmit} className="hr-login__form">
              <Form.Group className="mb-3 hr-login__group">
                <Form.Label className="hr-login__label">Email</Form.Label>
                <Form.Control
                  className="hr-login__control"
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  required
                  placeholder="name@company.com"
                  disabled={loading}
                  autoComplete="email"
                />
              </Form.Group>

              <Form.Group className="mb-2 hr-login__group">
                <Form.Label className="hr-login__label">Password</Form.Label>
                <Form.Control
                  className="hr-login__control"
                  type="password"
                  name="password"
                  value={formData.password}
                  onChange={handleChange}
                  required
                  placeholder="Enter your password"
                  disabled={loading}
                  autoComplete="current-password"
                />
              </Form.Group>

              <div className="hr-login__meta">
                <span>For account recovery, contact your administrator.</span>
              </div>

              <Motion.div whileHover={{ scale: 1.005 }} whileTap={{ scale: 0.995 }}>
                <Button
                  type="submit"
                  variant="primary"
                  className="hr-login__btn"
                  disabled={loading}
                >
                  {loading ? 'Logging in...' : 'Sign In'}
                </Button>
              </Motion.div>
            </Form>
          </Motion.div>

          <nav className="signin-links"><Link to="/register-company">Register a company</Link></nav>
          {/* Footer */}
          <div className="hr-login__footer">
            <span>© {new Date().getFullYear()} HR Suite — All rights reserved.</span>
          </div>
        </Motion.div>
      </Container>
    </div>
  );
};

export default LoginPage;
