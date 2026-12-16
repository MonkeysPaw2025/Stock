import { useEffect, useRef, useState } from 'react';

import { TextField } from '@/ui';

/** Props for {@link NoteField}. */
export interface NoteFieldProps {
  /** The stored note, or `null`. */
  value: string | null;
  /** Called with the trimmed text (or `null` when it is empty) once it differs from the stored note. */
  onCommit: (note: string | null) => void;
  label: string;
  placeholder: string;
  maxLength?: number;
  testID?: string;
}

/**
 * A short note that saves itself: when the field loses focus, and when it goes away with text
 * still in it (the sheet closed while typing). There is no save button to forget.
 */
export function NoteField({ value, onCommit, label, placeholder, maxLength = 300, testID }: NoteFieldProps) {
  const [text, setText] = useState(value ?? '');
  // The stored note changed from elsewhere (undo, another log): show that one.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setText(value ?? '');
  }

  const commit = (): void => {
    const next = text.trim();
    if (next !== (value ?? '')) onCommit(next.length > 0 ? next : null);
  };
  // The latest commit, for the unmount below: it must see the text as it is then.
  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });
  useEffect(() => () => latest.current(), []);

  return (
    <TextField
      label={label}
      value={text}
      onChangeText={setText}
      onBlur={commit}
      placeholder={placeholder}
      multiline
      maxLength={maxLength}
      showCount={text.length > maxLength - 60}
      testID={testID}
    />
  );
}
