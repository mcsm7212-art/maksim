/** A short note about the law beside a form or a button: what matters now stands in the note, the rest (what "employee"
 *  means, the numbers of the law, whom to ask) opens under `word`. Texts come translated. `live`: the note appears after a
 *  choice in the form, so a screen reader says it. */
export default function LawBox({ text, more, word, live }: { text: string; more?: string; word: string; live?: boolean }) {
  return (
    <div className="note law sm" style={{ margin: 0 }}>
      <span role={live ? 'status' : undefined}>⚖️ {text}</span>
      {more && <details className="law-more"><summary>{word}</summary><span>{more}</span></details>}
    </div>
  );
}
