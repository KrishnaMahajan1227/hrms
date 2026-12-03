import { useContext } from 'react';
import { Container, Card, Row, Col } from 'react-bootstrap';
import { AuthContext } from '../context/authContext';
import { Link } from 'react-router-dom';
import { motion as Motion } from 'framer-motion';
import '../styles/DashboardPage.css';

const DashboardPage = () => {
  const { user } = useContext(AuthContext);

  if (!user) return <div>Loading...</div>;

  const availableModules = user.modules || [];

  return (
    <Container className="mt-5 hr-dashboard-container" style={{ background: 'linear-gradient(135deg, #ffecd2, #fcb69f)' }}>
      <Motion.h2
        className="hr-dashboard-title"
        style={{ color: '#d81b60', fontWeight: 'bold' }}
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        Welcome, {user.name}!
      </Motion.h2>
      <Row>
        {availableModules.includes('EmployeeMaster') && (
          <Col md={4} className="mb-3">
            <Motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5 }}
            >
              <Card className="hr-dashboard-card" style={{ borderColor: '#d81b60' }}>
                <Card.Body>
                  <Card.Title>Employee Master</Card.Title>
                  <Card.Text>Manage employee records</Card.Text>
                  <Link to="/employees" className="btn btn-primary" style={{ backgroundColor: '#ff6f61', border: 'none' }}>
                    Go to Employee Master
                  </Link>
                </Card.Body>
              </Card>
            </Motion.div>
          </Col>
        )}
        {availableModules.includes('OrgStructure') && (
          <Col md={4} className="mb-3">
            <Motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5 }}
            >
              <Card className="hr-dashboard-card" style={{ borderColor: '#d81b60' }}>
                <Card.Body>
                  <Card.Title>Organization Structure</Card.Title>
                  <Card.Text>Manage departments, designations, and locations</Card.Text>
                  <Link to="/org-structure" className="btn btn-primary" style={{ backgroundColor: '#ff6f61', border: 'none' }}>
                    Go to Org Structure
                  </Link>
                </Card.Body>
              </Card>
            </Motion.div>
          </Col>
        )}
        {availableModules.includes('Attendance') && (
          <Col md={4} className="mb-3">
            <Motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5 }}
            >
              <Card className="hr-dashboard-card" style={{ borderColor: '#d81b60' }}>
                <Card.Body>
                  <Card.Title>Attendance</Card.Title>
                  <Card.Text>Track employee attendance</Card.Text>
                  <Link to="/attendance" className="btn btn-primary" style={{ backgroundColor: '#ff6f61', border: 'none' }}>
                    Go to Attendance
                  </Link>
                </Card.Body>
              </Card>
            </Motion.div>
          </Col>
        )}
        {availableModules.includes('LeaveManagement') && (
          <Col md={4} className="mb-3">
            <Motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5 }}
            >
              <Card className="hr-dashboard-card" style={{ borderColor: '#d81b60' }}>
                <Card.Body>
                  <Card.Title>Leave Management</Card.Title>
                  <Card.Text>Manage employee leaves</Card.Text>
                  <Link to="/leaves" className="btn btn-primary" style={{ backgroundColor: '#ff6f61', border: 'none' }}>
                    Go to Leave Management
                  </Link>
                </Card.Body>
              </Card>
            </Motion.div>
          </Col>
        )}
      </Row>
    </Container>
  );
};

export default DashboardPage;