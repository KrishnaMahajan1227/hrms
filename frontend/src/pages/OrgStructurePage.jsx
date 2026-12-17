import { apiBase } from '../api';
import { useState, useEffect, useContext } from 'react';
import { Container, Table, Button, Modal, Form, Alert, Row, Col, Card } from 'react-bootstrap';
import { AuthContext } from '../context/authContext';
import ProtectedRoute from '../components/ProtectedRoute';
import axios from 'axios';
import { motion as Motion } from 'framer-motion';
import '../styles/OrgStructurePage.css';

const OrgStructurePage = () => {
  const { user } = useContext(AuthContext);
  const [departments, setDepartments] = useState([]);
  const [designations, setDesignations] = useState([]);
  const [locations, setLocations] = useState([]);

  const [showModal, setShowModal] = useState(false);
  const [formData, setFormData] = useState({ name: '', type: 'department' });
  const [editingId, setEditingId] = useState(null);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => { if (user) fetchData(); }, [user]);

  const fetchData = async () => {
    setError('');
    setLoading(true);
    try {
      const token = localStorage.getItem('token');
      const config = { headers: { Authorization: `Bearer ${token}` } };

      const [deptRes, desigRes, locRes] = await Promise.all([
        axios.get(`${apiBase}/api/org-structure/departments`, config),
        axios.get(`${apiBase}/api/org-structure/designations`, config),
        axios.get(`${apiBase}/api/org-structure/locations`, config),
      ]);

      setDepartments(deptRes.data);
      setDesignations(desigRes.data);
      setLocations(locRes.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to fetch data');
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint =
        formData.type === 'department' ? 'departments'
        : formData.type === 'designation' ? 'designations'
        : 'locations';

      const method = editingId ? 'put' : 'post';
      const url = editingId
        ? `${apiBase}/api/org-structure/${endpoint}/${editingId}`
        : `${apiBase}/api/org-structure/${endpoint}`;

      await axios[method](url, { name: formData.name,...(formData.type==='designation' && {departmentId:formData.departmentId || null}) }, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });

      await fetchData();
      setShowModal(false);
      setFormData({ name: '', type: 'department' });
      setEditingId(null);
    } catch (err) {
      setError(err.response?.data?.message || 'Operation failed');
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = (item, type) => {
    setFormData({ name: item.name, type, departmentId:item.departmentId || '' });
    setEditingId(item._id);
    setShowModal(true);
  };

  const handleDelete = async (id, type) => {
    if (window.confirm(`Are you sure you want to delete this ${type}?`)) {
      setLoading(true);
      try {
        await axios.delete(`${apiBase}/api/org-structure/${type}s/${id}`, {
          headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
        });
        await fetchData();
      } catch (err) {
        setError(err.response?.data?.message || 'Delete failed');
      } finally {
        setLoading(false);
      }
    }
  };

  if (!user) return <div>Loading...</div>;

  return (
    <ProtectedRoute roles={['Admin', 'HR']} modules={['OrgStructure']}>
      <div className="org-structure-pro">
        <Container className="org-container">
          {/* Header */}
          <div className="org-header">
            <div>
              <h2 className="org-title">Organization Structure</h2>
              <p className="org-subtitle">Departments, Designations, and Locations</p>
            </div>
            <div className="org-actions">
              <Button className="org-btn-primary" onClick={() => {setEditingId(null);setFormData({name:'',type:'department'});setError('');setShowModal(true);}} disabled={loading}>
                + Add New
              </Button>
            </div>
          </div>

          {/* Alerts */}
          {error && <Alert variant="danger" className="org-alert">{error} <Button variant="light" disabled={loading} onClick={fetchData}>Retry</Button></Alert>}


          {/* Grids */}
          <Row className="g-4">
            {/* Departments */}
            <Col xs={12} xl={4}>
              <Card className="org-card">
                <Card.Header className="org-card__header">
                  <span>Departments</span>
                </Card.Header>
                <Card.Body className="org-card__body">
                  <div className="table-wrap">
                    <Table hover responsive="sm" className="org-table m-0">
                      <thead>
                        <tr><th>Name</th><th className="text-end">Actions</th></tr>
                      </thead>
                      <tbody>
                        {departments.length ? departments.map((dept) => (
                          <Motion.tr key={dept._id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
                            <td className="org-strong">{dept.name}</td>
                            <td className="text-end">
                              <div className="d-inline-flex gap-2">
                                <Button
                                  variant="outline-secondary"
                                  size="sm"
                                  className="org-btn-outline"
                                  onClick={() => handleEdit(dept, 'department')}
                                  disabled={loading}
                                >
                                  Edit
                                </Button>
                                <Button
                                  variant="outline-danger"
                                  size="sm"
                                  className="org-btn-danger"
                                  onClick={() => handleDelete(dept._id, 'department')}
                                  disabled={loading}
                                >
                                  Delete
                                </Button>
                              </div>
                            </td>
                          </Motion.tr>
                        )) : (
                          <tr><td colSpan="2" className="text-center text-muted">No departments found</td></tr>
                        )}
                      </tbody>
                    </Table>
                  </div>
                </Card.Body>
              </Card>
            </Col>

            {/* Designations */}
            <Col xs={12} xl={4}>
              <Card className="org-card">
                <Card.Header className="org-card__header">
                  <span>Designations</span>
                </Card.Header>
                <Card.Body className="org-card__body">
                  <div className="table-wrap">
                    <Table hover responsive="sm" className="org-table m-0">
                      <thead>
                        <tr><th>Name</th><th className="text-end">Actions</th></tr>
                      </thead>
                      <tbody>
                        {designations.length ? designations.map((desig) => (
                          <Motion.tr key={desig._id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
                            <td className="org-strong">{desig.name}<small className='d-block text-muted'>{departments.find(d=>d._id===desig.departmentId)?.name || 'All departments'}</small></td>
                            <td className="text-end">
                              <div className="d-inline-flex gap-2">
                                <Button
                                  variant="outline-secondary"
                                  size="sm"
                                  className="org-btn-outline"
                                  onClick={() => handleEdit(desig, 'designation')}
                                  disabled={loading}
                                >
                                  Edit
                                </Button>
                                <Button
                                  variant="outline-danger"
                                  size="sm"
                                  className="org-btn-danger"
                                  onClick={() => handleDelete(desig._id, 'designation')}
                                  disabled={loading}
                                >
                                  Delete
                                </Button>
                              </div>
                            </td>
                          </Motion.tr>
                        )) : (
                          <tr><td colSpan="2" className="text-center text-muted">No designations found</td></tr>
                        )}
                      </tbody>
                    </Table>
                  </div>
                </Card.Body>
              </Card>
            </Col>

            {/* Locations */}
            <Col xs={12} xl={4}>
              <Card className="org-card">
                <Card.Header className="org-card__header">
                  <span>Locations</span>
                </Card.Header>
                <Card.Body className="org-card__body">
                  <div className="table-wrap">
                    <Table hover responsive="sm" className="org-table m-0">
                      <thead>
                        <tr><th>Name</th><th className="text-end">Actions</th></tr>
                      </thead>
                      <tbody>
                        {locations.length ? locations.map((loc) => (
                          <Motion.tr key={loc._id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
                            <td className="org-strong">{loc.name}</td>
                            <td className="text-end">
                              <div className="d-inline-flex gap-2">
                                <Button
                                  variant="outline-secondary"
                                  size="sm"
                                  className="org-btn-outline"
                                  onClick={() => handleEdit(loc, 'location')}
                                  disabled={loading}
                                >
                                  Edit
                                </Button>
                                <Button
                                  variant="outline-danger"
                                  size="sm"
                                  className="org-btn-danger"
                                  onClick={() => handleDelete(loc._id, 'location')}
                                  disabled={loading}
                                >
                                  Delete
                                </Button>
                              </div>
                            </td>
                          </Motion.tr>
                        )) : (
                          <tr><td colSpan="2" className="text-center text-muted">No locations found</td></tr>
                        )}
                      </tbody>
                    </Table>
                  </div>
                </Card.Body>
              </Card>
            </Col>
          </Row>

          {/* Add / Edit Modal */}
          <Modal
            show={showModal}
            onHide={() => { setShowModal(false); setEditingId(null); }}
            className="org-modal"
            centered
          >
            <Modal.Header closeButton className="org-modal__header">
              <Modal.Title>
                {(editingId ? 'Edit ' : 'Add ') + (formData.type.charAt(0).toUpperCase() + formData.type.slice(1))}
              </Modal.Title>
            </Modal.Header>
            <Modal.Body className="org-modal__body">
              <Form onSubmit={handleSubmit}>
                <Row className="g-3">
                  <Col md={6}>
                    <Form.Group controlId="org-type">
                      <Form.Label>Type</Form.Label>
                      <Form.Select
                        name="type"
                        value={formData.type}
                        onChange={handleChange}
                        required
                        disabled={loading || editingId}
                      >
                        <option value="department">Department</option>
                        <option value="designation">Designation</option>
                        <option value="location">Location</option>
                      </Form.Select>
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="org-name">
                      <Form.Label>Name</Form.Label>
                      <Form.Control
                        name="name"
                        value={formData.name}
                        onChange={handleChange}
                        required
                        placeholder="Enter name"
                        disabled={loading}
                      />
                    </Form.Group>
                  </Col>
                  {formData.type==='designation' && <Col xs={12}><Form.Group controlId="org-dept"><Form.Label>Department</Form.Label>
                    <Form.Select name="departmentId" value={formData.departmentId || ''} onChange={handleChange}>
                      <option value="">All departments</option>{departments.map(d=><option key={d._id} value={d._id}>{d.name}</option>)}
                    </Form.Select></Form.Group></Col>}
                </Row>
                {error && <Alert variant="danger" className="mt-3">{error}</Alert>}
                <div className="d-grid mt-4">
                  <Button type="submit" className="org-btn-primary" disabled={loading}>
                    {loading ? 'Saving…' : 'Save'}
                  </Button>
                </div>
              </Form>
            </Modal.Body>
          </Modal>
        </Container>
      </div>
    </ProtectedRoute>
  );
};

export default OrgStructurePage;
