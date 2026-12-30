// Removes internal fields from every API response.
const hidden = new Set(['__v', 'password', 'ownerPasswordHash', 'sessionVersion', 'tenantId', 'resumePublicId', 'scheduleRevision', 'bookingRevision', 'balanceVersion', 'requestKey', 'leaveYear', 'deferred']);
// The app itself needs the company code on these two responses.
const needsCompany = /^\/api\/(auth\/(login|me)|public\/config)\/?$/i;

module.exports = (req, res, next) => {
  const json = res.json;
  res.json = function (body) {
    if (body === undefined) return json.call(this, body);
    const keepCompany = needsCompany.test(req.originalUrl.split('?')[0]);
    const clean = JSON.parse(JSON.stringify(body, (key, value) => hidden.has(key) && !(keepCompany && key === 'tenantId') ? undefined : value));
    // Validation errors must not echo what was typed (it can be a password).
    if (Array.isArray(clean?.errors)) clean.errors.forEach(e => { delete e.value; });
    return json.call(this, clean);
  };
  next();
};
