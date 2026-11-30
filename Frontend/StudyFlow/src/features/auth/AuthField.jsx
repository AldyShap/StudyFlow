export default function AuthField({
  label,
  name,
  type = 'text',
  autoComplete,
  value,
  onChange,
  required = true,
  minLength,
  maxLength,
}) {
  return (
    <label className="form-field" htmlFor={name}>
      <span>{label}</span>
      <input
        id={name}
        name={name}
        type={type}
        autoComplete={autoComplete}
        value={value}
        onChange={onChange}
        required={required}
        minLength={minLength}
        maxLength={maxLength}
      />
    </label>
  )
}
