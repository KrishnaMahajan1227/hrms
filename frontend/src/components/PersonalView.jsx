export function ViewSwitch({ mine, onChange, name, disabled = false }) {
  return <div className="personal-switch" role="group" aria-label={name + ' view'}>
    {[[true,'My '+name],[false,'Team '+name]].map(([personal,label]) =>
      <button key={label} type="button" aria-pressed={mine===personal} disabled={disabled}
        onClick={()=>onChange(personal)}>{label}</button>)}
  </div>;
}
