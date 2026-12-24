// The notes identify the owner and scope, but not daily effort. These eight
// editable prompts are a proposed distribution and never a record of attendance.
const websiteDays = ['12','14','15','16','17','18','21','22'].map(d => '2026-12-' + d);
const start = '2026-12-23';
const website = 'Megvica Website Revamp';
const crm = 'Worklane CRM';
const assignments = [
  {
    key:'kartik', track:'Frontend', branch:'leads', partner:'Pradnya and Rohan', pages:'27–28',
    area:'Lead intake, calls and follow-ups', previous:'FAQ, contact and content',
    notes:[
      'Home • FAQ section', 'Home • Contact Us section', 'Let’s Talk page',
      'Case studies • write the last three pages', 'Case studies • edit the last three pages',
      'Industries • draft copy for nine pages', 'Industries • write and arrange nine page narratives',
      'Industries • check content across all nine pages'
    ],
    first:'Search leads, open history by ID and compare manager and executive views.',
    core:['Build the public enquiry and manual lead forms.', 'Add validation and assignment to an active executive.',
      'Save a call and schedule or move a follow-up. Show validation errors.', 'Separate Won and Lost forms. Send Won to the Admin queue.'],
    integrate:'Connect recall, correction and resubmission after an Admin return.',
    verify:'Demo an enquiry through assignment, call, follow-up, Won and a separate Lost with recall.'
  },
  {
    key:'sujal', track:'Frontend', branch:'projects', partner:'Pradnya, Pranita and Anjali', pages:'29–30',
    area:'Admin review, projects and tasks', previous:'Shared layouts, About and page content',
    notes:[
      'Home • Client Perspective', 'Company • About page', 'Services • Product Design',
      'Common pages • shared HTML structure', 'Common pages • shared CSS',
      'About landing page • update content', 'Industries landing page • update content', 'Services landing page • update content'
    ],
    first:'Open the Admin review queue and a draft project as the assigned PM.',
    core:['Add return and approval forms with a decision note.', 'Build planning dates and the team picker.',
      'Save members and tasks. Show errors before activation.', 'Connect employee work updates and progress.'],
    integrate:'Add PM review, delay, hold and resume forms. Verify closure rules.',
    verify:'Demo a returned sale, a project plan, assigned work, a PM correction and valid closure.'
  },
  {
    key:'shravni', track:'Frontend', branch:'dashboard', partner:'Anjali', pages:'31–32',
    area:'Dashboards, reports and shared UI', previous:'Business Relevance and service categories',
    notes:[
      'Home • Business Relevance', 'Services main page • structure', 'Services main page • category links',
      'Technology & Engineering', 'Design and Digital Experience', 'People & Consulting',
      'Digital Growth', 'Services main page • check links to all four categories'
    ],
    first:'Build a common card and an action list. Compare Admin and Employee views.',
    core:['Connect shared navigation, public enquiry and role cards.', 'Check all five dashboards, Users and protected routes.',
      'Connect the reminder queue and safe empty states.', 'Link report filters, ageing and drill-downs to the right IDs.'],
    integrate:'Check reminders and role totals against the API. Verify links with Kartik and Sujal.',
    verify:'Demo all five roles, one real drill-down, reminder counts and a filtered report.'
  },
  {
    key:'pradnya', track:'Backend', branch:'sales', partner:'Kartik and Sujal', pages:'33–34',
    area:'Lead intake, validation and assignment APIs', previous:'Navigation, discovery and design services',
    notes:[
      'Home • Service Discovery', 'Shared header and footer', 'Home • Insights section', 'Company • Why Partner',
      'Services • Custom Software', 'Services • Website Design and Design System',
      'Services • UI/UX Design', 'Services • Brand Identity and Creative Solutions'
    ],
    first:'Return a scoped lead list and detail by ID. Apply the same access checks to both.',
    core:['Add public and manual intake with field validation.', 'Validate leads and assign or reassign an active executive.',
      'Verify ownership on every read and record assignment history.', 'Return only pending Won records to the Admin queue.'],
    integrate:'Retest lists after reassignment and a returned Won. Compare history with Rohan.',
    verify:'Demo intake through assignment, denied access by another executive and the correct Admin queue.'
  },
  {
    key:'rohan', track:'Backend', branch:'followups', partner:'Kartik', pages:'35–36',
    area:'Calls, follow-ups and sales outcomes APIs', previous:'Selected Work, industry pages and case studies',
    notes:[
      'Home • Selected Work', 'Industries • shared HTML, CSS and JS structure for nine pages',
      'Industries • Retail & E-commerce and Healthcare', 'Industries • Manufacturing and Finance',
      'Industries • Education and Real Estate', 'Industries • build and check all nine pages',
      'Our Work page', 'Case study detail pages • HTML, CSS and JS structure'
    ],
    first:'Read calls and pending follow-ups for an assigned lead. Deny a different executive.',
    core:['Save calls against the assigned lead.', 'Schedule a follow-up with a reminder.',
      'Reschedule without duplicate reminders.', 'Save Won and Lost, cancel obsolete follow-ups and pass Won to Admin.'],
    integrate:'Support optional Lost recall, reopening and resubmission after an Admin return.',
    verify:'Demo call history, one active reminder after rescheduling, Won review and Lost recall.'
  },
  {
    key:'pranita', track:'Backend', branch:'tasks', partner:'Sujal', pages:'37–38',
    area:'Approvals, projects and task APIs', previous:'Hero, industry landing and technology services',
    notes:[
      'Home • banner and hero', 'Home • Practical Perspective', 'Industries landing page',
      'Services • ERP and CRM', 'Services • Web Development', 'Services • Mobile Apps and E-commerce',
      'Services • Automation and Integration', 'Insights landing page'
    ],
    first:'Read scoped project and task lists. Test employee and PM access.',
    core:['Allow Admin to return a Won with a reason or approve into a single draft.', 'Save the plan, manager and project dates.',
      'Validate members and create the first assigned task.', 'Check prerequisites before activation and accept work updates.'],
    integrate:'Implement PM review, corrections, hold, resume and safe project closure.',
    verify:'Demo a repeated approval creating only one draft, PM review and denial of early closure.'
  },
  {
    key:'anjali', track:'Backend', branch:'reports', partner:'Sujal and Shravni', pages:'39–40',
    area:'Dashboards, reminders, delays and reports APIs', previous:'Company, HR and marketing services',
    notes:[
      'Home • Considered Process', 'Home • Technology Ecosystem', 'Company • Vision, Mission and Leadership',
      'Services • HR Consulting and SEO', 'Services • HRMS and Employee Workflows', 'Services • Social and Content',
      'Services • Paid Campaigns and Advertising Creative', 'Services • Analytics'
    ],
    first:'Verify login, Users and a denied request. Build Admin counts and register reviewed routes.',
    core:['Add actions for the other four dashboards.', 'Check totals for each role against its permitted rows.',
      'Build reminder and overdue queues.', 'Add scoped reports and filters with matching record IDs.'],
    integrate:'Record deadlines, revisions and delay history. Match reminders and totals with the frontend.',
    verify:'Demo role totals, one denied report, reminder targets and delay history against stored data.'
  }
];

function milestones(a, days) {
  const ui = a.track === 'Frontend';
  const plan = [
    ui ? 'Start mock mode and sign in as two demo roles.' : 'Check Node, Git and MySQL locally. Run the eight starter tests.',
    ui ? 'Practise arrays and forms. Sketch the first screen.' : 'Use a clean local test database. Check health and login.',
    ui ? 'Build a practice list. Agree request fields and sample ID with your API partner.'
       : 'Trace the Users route. Agree permissions, fields and a sample response.',
    a.first,
    ui ? 'Compare a real GET with the UI, including an empty result.' : 'Register the read route. Show a permitted and a denied response.',
    ...a.core,
    ui ? 'Demonstrate a linked save in API mode. Reload and list remaining blockers.' : 'Test history and duplicate requests. Share results with the UI partner.',
    a.integrate,
    ui ? 'Show a rejected action, correction and successful retry.' : 'Test ownership, repeated approval and invalid transitions.',
    'Trace an enquiry to an approved draft. Check returned Won and Lost paths with the same lead IDs.',
    'Verify the PM plan, task updates, delay, review and closure against the saved counts.',
    'Freeze features. Run the shared workflow on one commit and document any broken handoff.',
    ui ? 'Test all five roles, mobile, empty lists, invalid fields and repeated saves.' : 'Test signed-out, wrong-owner and duplicate requests against demo records.',
    'Fix integration failures first and rerun each failed case with your partner.',
    'Buffer • resolve blockers or repeat the workflow from a clean test setup.',
    'Buffer • rebuild, rehearse and share remaining risks with Krishna.',
    a.verify
  ];
  const titles = ['Setup and first read', 'Core workflow', 'Integration and permissions', 'Testing and demo'];
  return titles.map((phase, i) => {
    const dates = days.slice(i*5, i*5+5);
    return {
      title:a.track+' '+(i+1)+'/4 · '+a.area+' · '+phase,
      description:[
        'Worklane V6 • pages '+a.pages+' • feature/'+a.branch+' • Partner team: '+a.partner+'.',
        'Use fictional CRM records. Follow docs/API-Contract.md. Report the tested result and any blocker to Krishna.',
        ...dates.map((date,j) => date+'  ·  '+plan[i*5+j])
      ].join('\n'),
      start:dates[0], end:dates[4], plannedDates:dates, estimatedHours:40
    };
  });
}
module.exports = { start, website, crm, websiteDays, assignments, milestones };
