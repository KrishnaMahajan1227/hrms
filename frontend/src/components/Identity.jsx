import { Link } from "react-router-dom";
export default function Identity({ to = "/" }) {
  return (
    <Link className="suite-id" to={to} aria-label="HR Suite home">
      <img width="33" height="33" src="/suite.svg" alt="" />
      HR Suite
    </Link>
  );
}
