import axios from 'axios';

export async function downloadFile(url, filename) {
  const { data } = await axios.get(url, {
    headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` },
    responseType: 'blob',
  });
  const objectUrl = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
