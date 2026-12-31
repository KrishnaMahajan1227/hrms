import { apiBase } from '../api';
import { useCallback, useState, useEffect, useContext } from 'react';
import { Container, Card, Row, Col, Alert } from 'react-bootstrap';
import { AuthContext } from '../context/authContext';
import ProtectedRoute from '../components/ProtectedRoute';
import axios from 'axios';
import { motion as Motion } from 'framer-motion';
import '../styles/EmployeeDashboard.css';

const EmployeeDashboard = () => {
  const { user } = useContext(AuthContext);
  const [leaveBalance, setLeaveBalance] = useState({ casual: 0, sick: 0, maternity: 0 });
  const [recentLeaves, setRecentLeaves] = useState([]);
  const [recentAttendance, setRecentAttendance] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [error, setError] = useState('');

  const fetchData = useCallback(async () => {
    try {
      const [balanceRes, leavesRes, attendanceRes, notificationRes] = await Promise.all([
        axios.get(`${apiBase}/api/leaves/balance`, {
          headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
        }),
        axios.get(`${apiBase}/api/leaves`, {
          headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
        }),
        axios.get(`${apiBase}/api/attendance`, {
          headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
        }),
        axios.get(`${apiBase}/api/leaves/notifications`, {
          headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
        }),
      ]);
      const userBalance = balanceRes.data.find(b => b.employeeId === user.employeeId) || { casual: 0, sick: 0, maternity: 0 };
      setLeaveBalance(userBalance);
      setRecentLeaves(leavesRes.data.slice(0, 5));
      setRecentAttendance(attendanceRes.data.slice(0, 5));
      setNotifications(notificationRes.data.slice(0, 5));
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to fetch data');
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      fetchData();
    }
  }, [user, fetchData]);

  if (!user) return <div>Loading...</div>;

  return (
    <ProtectedRoute roles={['Employee']}>
      <Container className="mt-5 hr-employee-dashboard-container">
        <Motion.h2
          className="hr-employee-dashboard-title"
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          Welcome, {user.name}
        </Motion.h2>
        {error && (
          <Motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
            <Alert variant="danger">{error}</Alert>
          </Motion.div>
        )}

        <Row>
          <Col md={4}>
            <Motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5 }}
            >
              <Card className="hr-employee-dashboard-card">
                <Card.Header>Leave Balance</Card.Header>
                <Card.Body>
                  <Card.Title>
                    Casual: {leaveBalance.casual} Days<br />
                    Sick: {leaveBalance.sick} Days<br />
                    Maternity: {leaveBalance.maternity} Days
                  </Card.Title>
                  <Card.Text>Available leave balances</Card.Text>
                </Card.Body>
              </Card>
            </Motion.div>
          </Col>
          <Col md={4}>
            <Motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5, delay: 0.2 }}
            >
              <Card className="hr-employee-dashboard-card">
                <Card.Header>Recent Leaves</Card.Header>
                <Card.Body>
                  {recentLeaves.length ? (
                    <ul>
                      {recentLeaves.map((leave) => (
                        <li key={leave._id}>
                          {new Date(leave.startDate).toLocaleDateString()} -{' '}
                          {new Date(leave.endDate).toLocaleDateString()}: {leave.reason} ({leave.leaveType}, {leave.status})
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>No recent leaves</p>
                  )}
                </Card.Body>
              </Card>
            </Motion.div>
          </Col>
          <Col md={4}>
            <Motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5, delay: 0.4 }}
            >
              <Card className="hr-employee-dashboard-card">
                <Card.Header>Recent Attendance</Card.Header>
                <Card.Body>
                  {recentAttendance.length ? (
                    <ul>
                      {recentAttendance.map((att) => (
                        <li key={att._id}>
                          {new Date(att.date).toLocaleDateString()}: {att.status}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>No recent attendance</p>
                  )}
                </Card.Body>
              </Card>
            </Motion.div>
          </Col>
        </Row>

        <Row className="mt-4">
          <Col>
            <Motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.6 }}
            >
              <Card className="hr-employee-dashboard-card">
                <Card.Header>Notifications</Card.Header>
                <Card.Body>
                  {notifications.length ? (
                    <ul>
                      {notifications.map((notif) => (
                        <li key={notif._id} className={notif.read ? '' : 'unread'}>
                          {notif.message} ({new Date(notif.createdAt).toLocaleString()})
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>No notifications</p>
                  )}
                </Card.Body>
              </Card>
            </Motion.div>
          </Col>
        </Row>
      </Container>
    </ProtectedRoute>
  );
};

export default EmployeeDashboard;