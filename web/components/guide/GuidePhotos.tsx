'use client';
import { useRef, useState, type ComponentProps } from 'react';
import PhotoPicker from '@/components/PhotoPicker';
import { useLang } from '@/components/I18n';
import PhotoMark from './PhotoMark';

const labels = {
  en: 'Mark a spot on a photo',
  es: 'Marcar un punto en una foto',
  ru: 'Отметить место на фото',
};

/** A local file is opened separately. Only the copy explicitly accepted by the customer
 * joins the ordinary picker with its limits, draft and upload behaviour. */
function MarkButton({ add }: { add: (file: File) => void }) {
  const lang = useLang();
  const [file, setFile] = useState<File | null>(null), input = useRef<HTMLInputElement>(null);
  return <div>
    <button type="button" className="btn ghost sm wrapbtn" onClick={() => input.current?.click()}>{labels[lang]}</button>
    <input ref={input} type="file" hidden accept="image/*" onChange={(e) => {
      const picked = e.currentTarget.files?.[0];
      e.currentTarget.value = '';
      if (picked) setFile(picked);
    }} />
    {file && <PhotoMark file={file} onClose={() => setFile(null)} add={add} />}
  </div>;
}

export default function GuidePhotos(props: ComponentProps<typeof PhotoPicker>) {
  return <PhotoPicker {...props} renderExtra={process.env.NEXT_PUBLIC_NF_GUIDE === '0' ? undefined : (add) => <MarkButton add={add} />} />;
}
