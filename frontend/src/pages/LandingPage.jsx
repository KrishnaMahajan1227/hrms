import teamImage from '../assets/team-at-work.webp';
import { createElement, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock3,
  Users,
  ListChecks,
  CalendarDays,
  Plus,
  PlayCircle,
  BriefcaseBusiness,
  Target,
  Megaphone,
  Workflow,
} from 'lucide-react';
import Identity from '../components/Identity';

import '../styles/LandingPage.css';

const tours = [
  [
    'Employee',
    Clock3,
    'Start your day',
    'Check in, take breaks and review your attendance history.',
    'Checked in',
    '09:00 AM',
    'Work session active',
  ],
  [
    'Manager',
    ListChecks,
    'Plan team projects',
    'Assign tasks, follow progress and review time from your team.',
    'Website launch',
    '3 of 4',
    'Tasks complete',
  ],
  [
    'HR',
    Users,
    'Welcome new hires',
    'Add employee details, department and reporting manager in one form.',
    'New employee',
    'Design',
    'Department assigned',
  ],
  [
    'Admin',
    BriefcaseBusiness,
    Target,
    Megaphone,
    Workflow,
    'Organise your company',
    'Manage company structure, employee access and review queues.',
    'Leave requests',
    'All clear',
    'No pending reviews',
  ],
];
const questions = [
  [
    'How do I get an employee account?',
    'Ask your company administrator or HR team to add you. Sign in with the work email and credentials they provide.',
  ],
  [
    'Do I need separate logins for my team and my own work?',
    'One account gives you access to your personal workspace and the team tools enabled for your role.',
  ],
  [
    'How do I reset my password?',
    'If you can sign in, open Account and choose Change password. If you are locked out, contact your company administrator.',
  ],
  [
    'How do I set up a new organisation?',
    <>
      Use <Link to="/register-company">company registration</Link> to submit your organisation details
      for review. Existing team members can sign in directly.
    </>,
  ],
];
export default function LandingPage() {
  const [role, choose] = useState(0);
  const [name, Icon, title, copy, label, value, status] = tours[role];
  return (
    <div className="portal launchpad">
      <a className="jump" href="#main">
        Skip to content
      </a>
      <header>
        <Identity />
        <nav aria-label="Explore">
          <a href="#workflows">How it works</a>
          <a href="#tour">Explore roles</a>
          <a href="#help">Help</a>
        </nav>
        <Link className="outline" to="/login">
          Sign in <ArrowUpRight size={17} />
        </Link>
      </header>
      <main id="main">
        <section className="intro">
          <div>
            <span className="eyebrow">
              <i /> HR software for growing teams
            </span>
            <h1>
              One place for
              <br />
              <em>people & work.</em>
            </h1>
            <p>
              HR Suite brings attendance, projects, leave and performance reviews together. Employees log
              work once and managers review it in the same workspace.
            </p>
            <div className="launch">
              <Link className="cta" to="/login">
                Sign in to HR Suite <ArrowRight size={19} />
              </Link>
              <a href="#workflows">
                <PlayCircle size={20} />
                See how it works
              </a>
            </div>
            <div className="setup">
              New organisation?{' '}
              <Link to="/register-company">
                Register a company <ArrowUpRight size={15} />
              </Link>
            </div>
          </div>
          <div className="product-demo" aria-label="Sample employee workspace">
            <div className="mini-title">
              <span>
                <img src="/suite.svg" width="22" alt="" /> Your workspace
              </span>
              <small>Preview</small>
            </div>
            <div className="mini-art">
              <strong>Good morning, Asha</strong>
              <span>Monday, 9:00 AM</span>
            </div>
            <div className="mini-grid">
              <div>
                <Clock3 size={18} /> Attendance <b>Checked in</b>
              </div>
              <div>
                <ListChecks size={18} /> Today’s tasks <b>2 of 3 done</b>
              </div>
            </div>
            <div className="mini-row">
              <span className="stamp">
                <CalendarDays size={20} />
              </span>
              <span>
                Weekly timesheet<small>3 entries ready for review</small>
              </span>
              <Check size={19} />
            </div>
          </div>
        </section>
        <section id="workflows" className="story">
          <div className="story-photo">
            <img src={teamImage} alt="Colleagues reviewing a project together" loading="lazy" />
          </div>
          <div>
            <span className="eyebrow">How it works</span>
            <h2>Less follow-up for the whole team.</h2>
            {[
              [
                Workflow,
                'From tasks to timesheets',
                'Time logged against assigned tasks appears in your daily timesheet. Past days open again when your manager approves a change request.',
              ],
              [
                Target,
                'From goals to reviews',
                'Set personal goals, track progress and discuss feedback. Reviews capture the progress recorded at self assessment.',
              ],
              [
                Megaphone,
                'Updates for the right people',
                'Schedule reminders for everyone, one department, a project team or selected employees.',
              ],
            ].map(([Symbol, heading, body]) => (
              <article key={heading}>
                <span className="stamp">{createElement(Symbol, { size: 20 })}</span>
                <div>
                  <h3>{heading}</h3>
                  <p>{body}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
        <section id="tour" className="tour">
          <div className="tour-head">
            <h2>Find your workspace</h2>
            <div role="group" aria-label="Preview a role">
              {tours.map(([r], i) => (
                <button key={r} type="button" aria-pressed={role === i} onClick={() => choose(i)}>
                  {r}
                </button>
              ))}
            </div>
          </div>
          <div key={name} className="preview" aria-live="polite">
            <div>
              <span className="stamp">
                <Icon />
              </span>
              <h3>{title}</h3>
              <p>{copy}</p>
              <Link to="/login">
                Sign in as {name} <ArrowRight size={16} />
              </Link>
            </div>
            <div className="sample">
              <small>{name} preview · Sample data</small>
              <div>
                {label}
                <b>{value}</b>
              </div>
              <span>
                <Check size={16} /> {status}
              </span>
            </div>
          </div>
        </section>
        <section id="help">
          <h2>Getting started</h2>
          <div>
            {questions.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <Plus size={18} />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <footer>
        <Identity />
        <span>© {new Date().getFullYear()} HR Suite</span>
      </footer>
    </div>
  );
}
