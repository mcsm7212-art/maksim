/** A form folded into its button: the list below it starts higher, and one tap opens the form in its place. Works without
 *  the page's script. `open`: when the form is the only thing to do here. */
export default function Fold({ label, open, className = '', id, children }: { label: React.ReactNode; open?: boolean; className?: string; id?: string; children: React.ReactNode }) {
  return <details className={`fold ${className}`.trim()} open={open} id={id}><summary className="btn">{label}</summary><div className="fold-in">{children}</div></details>;
}
