const Bulletin = require('../models/Bulletin');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Project = require('../models/Project');
const profiles = require('../config/accessProfiles');
const { fail } = require('./workforce');

const groups = ['People', 'Department', 'Team', 'Project'];
const roles = ['Everyone', 'Employee', 'Manager', 'HR', 'Admin', ...Object.keys(profiles)];
const hidden = '-readBy -recipients';

function activeFor(user, now = new Date()) {
  return {
    tenantId: user.tenantId,
    publishAt: { $lte: now },
    $and: [
      { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
      {
        $or: [
          { audience: { $in: ['Everyone', user.role, user.duty].filter(Boolean) } },
          { audience: { $in: groups }, recipients: user._id },
        ],
      },
    ],
  };
}

async function directory(user) {
  const { tenantId } = user;
  const [employees, accounts, projects] = await Promise.all([
    Employee.find({ tenantId }).select('name department userId managerUserId').sort({ name: 1 }).lean(),
    User.find({ tenantId, disabled: { $ne: true }, role: { $ne: 'Superadmin' } })
      .select('name')
      .lean(),
    Project.find({
      tenantId,
      archived: { $ne: true },
      ...(user.role === 'Manager' ? { ownerUserId: user._id } : {}),
    })
      .select('name memberIds')
      .sort({ name: 1 })
      .lean(),
  ]);
  const names = new Map(accounts.map((a) => [String(a._id), a.name]));
  const people = employees.filter((e) => names.has(String(e.userId)));
  const teams = [...new Set(people.map((e) => String(e.managerUserId)).filter((id) => names.has(id)))];
  const choices = {
    roles,
    People: people.map((e) => ({
      id: String(e._id),
      name: [e.name, e.department].filter(Boolean).join(' · '),
    })),
    Team: teams.map((id) => ({ id, name: names.get(id) + '’s team' })),
    Department: [
      ...new Set(people.map((e) => e.department).filter((s) => typeof s === 'string' && s.trim())),
    ]
      .sort()
      .map((name) => ({ id: name, name })),
    Project: projects.map((p) => ({ id: String(p._id), name: p.name })),
  };
  return { choices, people, projects };
}

async function publish(req, res) {
  const { title, body, kind = 'Notice', audience, targets, publishAt, expiresAt } = req.body || {};
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.length > 120 ||
    typeof body !== 'string' ||
    !body.trim() ||
    body.length > 2500 ||
    !['Notice', 'Reminder'].includes(kind) ||
    ![...roles, ...groups].includes(audience)
  )
    fail(400, 'Enter a title, message and valid audience.');
  const start = publishAt ? new Date(publishAt) : new Date(),
    end = expiresAt ? new Date(expiresAt) : null;
  if (!Number.isFinite(+start) || (end && (!Number.isFinite(+end) || end <= start || end <= new Date())))
    fail(400, 'Choose valid dates with expiry after publication and after now.');
  let recipients = [];
  if (groups.includes(audience)) {
    if (!Array.isArray(targets) || !targets.length || targets.length > 1000)
      fail(400, 'Select recipients.');
    const { choices, people, projects } = await directory(req.user);
    const ids = new Set(targets);
    const allowed = new Set(choices[audience].map((c) => c.id));
    if (targets.some((id) => !allowed.has(id))) fail(400, 'Choose current recipients in this company.');
    const members = new Set(
      projects.filter((p) => ids.has(String(p._id))).flatMap((p) => p.memberIds.map(String)),
    );
    recipients = [
      ...new Set(
        people
          .filter((e) =>
            audience === 'Project'
              ? members.has(String(e._id))
              : ids.has(
                  audience === 'Team'
                    ? String(e.managerUserId)
                    : audience === 'People'
                      ? String(e._id)
                      : e.department,
                ),
          )
          .map((e) => String(e.userId)),
      ),
    ];
    if (!recipients.length) fail(400, 'No active employees match your selection.');
  }
  const row = await Bulletin.create({
    tenantId: req.user.tenantId,
    author: req.user._id,
    title,
    body,
    kind,
    audience,
    publishAt: start,
    expiresAt: end,
    recipients,
    recipientCount: recipients.length || undefined,
  });
  res.status(201).json(await Bulletin.findById(row._id).select(hidden));
}

function register(router, roleMiddleware) {
  const publisher = roleMiddleware(['Manager', 'HR', 'Admin']);
  router.get('/bulletins/audiences', publisher, async (req, res) =>
    res.json((await directory(req.user)).choices),
  );
  router.get('/bulletins', async (req, res) => {
    const u = req.user;
    const sent = req.query.view === 'sent';
    if (sent && u.role === 'Employee') fail(403, 'Publisher access required.');
    const filter = sent
      ? { tenantId: u.tenantId, ...(u.role === 'Manager' ? { author: u._id } : {}) }
      : activeFor(u);
    res.json(
      await Bulletin.find(filter)
        .select(hidden)
        .sort({ publishAt: -1 })
        .populate('author', 'name')
        .lean(),
    );
  });
  router.post('/bulletins', publisher, publish);
  router.put('/bulletins/:id/read', async (req, res) => {
    const result = await Bulletin.updateOne(
      { ...activeFor(req.user), _id: req.params.id },
      { $addToSet: { readBy: req.user._id } },
    );
    if (!result.matchedCount) fail(404, 'Notice unavailable.');
    res.sendStatus(204);
  });
  router.delete('/bulletins/:id', publisher, async (req, res) => {
    const u = req.user;
    const row = await Bulletin.findOneAndDelete({
      tenantId: u.tenantId,
      _id: req.params.id,
      ...(u.role === 'Manager' ? { author: u._id } : {}),
    });
    if (!row) fail(404, 'Notice not found');
    res.sendStatus(204);
  });
}
module.exports = { register, activeFor, hidden };
