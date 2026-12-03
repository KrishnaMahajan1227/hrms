import { Link } from 'react-router-dom';
import teamPhoto from '../assets/team-at-work.webp';
import '../styles/LandingPage.css';

export default function LandingPage() {
  return <div className="entry">
    <header className="entry-nav"><Link className="entry-brand" to="/" aria-label="HR Suite home"><span className="entry-mark" aria-hidden="true"><i/><i/><i/></span>HR Suite</Link>
      <nav aria-label="Workspace access"><Link to="/register-company">Register a company</Link><Link className="entry-outline" to="/login">Sign in</Link></nav>
    </header>
    <main>
      <section className="entry-hero"><div className="entry-intro">
        <p className="entry-label">Employee portal</p>
        <h1>Your HR<br/><em>workspace.</em></h1>
        <p className="entry-description">Log your time, request leave and follow team approvals in one place.</p>
        <Link className="entry-primary" to="/login">Sign in to your workspace <span aria-hidden="true">→</span></Link>
      </div><figure className="entry-visual"><img src={teamPhoto} width="1080" height="720" fetchPriority="high" alt="Colleagues collaborating around a table in an office"/></figure></section>
      <section className="entry-paths" aria-label="Get started">
        <Link to="/login"><div><h2>Joining your team?</h2><p>Sign in with your work email and password.</p></div><span aria-hidden="true">→</span></Link>
        <Link to="/register-company"><div><h2>Setting up a company?</h2><p>Register your organisation and request an HR workspace.</p></div><span aria-hidden="true">→</span></Link>
      </section>
    </main><footer><span>HR Suite</span><span>People operations</span></footer>
  </div>;
}
