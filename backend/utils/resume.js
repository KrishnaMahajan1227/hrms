const MAX_BYTES = 2 * 1024 * 1024;
// The file's first bytes must match its extension, so a renamed file is refused.
const kinds = {
  pdf: { mime: 'application/pdf', magic: '25504446' },
  doc: { mime: 'application/msword', magic: 'd0cf11e0' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: '504b0304' },
};

function readResume(input) {
  const fail = message => { throw Object.assign(new Error(message), { status: 400 }); };
  if (!input) return null;
  if (typeof input.filename !== 'string' || typeof input.data !== 'string') fail('Attach a PDF or Word file');
  const filename = input.filename.split(/[\\/]/).pop().replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(-120);
  const kind = kinds[filename.split('.').pop().toLowerCase()];
  if (!kind) fail('Resume must be a PDF, DOC or DOCX file');
  const data = Buffer.from(input.data, 'base64');
  if (!data.length || data.length > MAX_BYTES) fail('Resume must be 2 MB or smaller');
  if (data.subarray(0, 4).toString('hex') !== kind.magic) fail('The resume file does not match its type');
  return { filename, mime: kind.mime, data };
}

const webLink = value => !value || /^https?:\/\/[^\s]+$/i.test(value);

module.exports = { readResume, webLink, MAX_BYTES };
