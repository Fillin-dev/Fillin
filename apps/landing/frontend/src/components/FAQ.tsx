import React from 'react';
import { Plus } from 'lucide-react';

const questions = [
  {
    question: 'Where does Fillin work?',
    answer:
      'Use Fillin in website text fields and rich-text editors. Browser address bars, settings pages, and password fields are excluded.',
  },
  {
    question: 'Can a shortcut insert an image or GIF?',
    answer:
      'Yes. Save a PNG, JPEG, or GIF with a shortcut like /setup. Press Ctrl + Space and confirm the preview to replace your trigger in a supported rich-text field. In plain-text fields or managed editors such as Google Docs, Gmail, and Notion, use the copy or download options instead. Download the original to keep a GIF animated.',
  },
  {
    question: 'Is my data secure?',
    answer:
      'Snippets stay in your browser. Export a full ZIP backup to keep images and GIFs before removing the extension or switching browsers. JSON backups contain text only.',
  },
  {
    question: 'What if I forget my snippet trigger?',
    answer:
      'Press ⌘ + Shift + K on Mac, or Ctrl + Shift + K on Windows. Search your library and press Enter to select a snippet. Images and GIFs open a confirmation preview.',
  },
  {
    question: 'Is Fillin free?',
    answer: 'Yes. Fillin is free and open-source, with no account required.',
  },
];

export const FAQ = () => (
  <section id="faq" className="section-shell section-space faq-layout">
    <div>
      <p className="section-kicker">A few good questions</p>
      <h2 className="section-title">
        Good questions.
        <br />
        <span className="serif-muted">Simple answers.</span>
      </h2>
    </div>
    <div className="faq-list">
      {questions.map(({ question, answer }) => (
        <details key={question} className="faq-item">
          <summary>
            <span>{question}</span>
            <Plus size={18} strokeWidth={1.5} aria-hidden="true" />
          </summary>
          <div className="faq-answer">
            <p>{answer}</p>
          </div>
        </details>
      ))}
    </div>
  </section>
);
