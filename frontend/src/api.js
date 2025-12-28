
// frontend/src/api.js
import axios from 'axios';

export const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:5000';

export const api = axios.create({
  baseURL: `${API_BASE}/api`
});

// Rows
export const fetchRows = () => api.get('/rows').then(r => r.data);
export const createRow = (payload = {}) => api.post('/rows', payload).then(r => r.data);
export const updateRow = (id, payload) => api.put(`/rows/${id}`, payload).then(r => r.data);
export const deleteRow = (id) => api.delete(`/rows/${id}`).then(r => r.data);

// File upload
export const uploadFile = async (file) => {
  const fd = new FormData();
  fd.append('file', file);
  const res = await api.post('/upload', fd, {
    headers: { 'Content-Type': 'multipart/form-data' }
  });
  return res.data; // { fileUrl, fileType }
};
