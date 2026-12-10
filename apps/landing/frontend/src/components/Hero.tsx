import React from 'react';
import { DownloadButtons } from './DownloadButtons';
import { HeroShortcutDemo } from './HeroShortcutDemo';

export const Hero = () => (
  <section className="cinematic-hero" aria-labelledby="hero-title">
    <h1 id="hero-title" className="cinematic-title animate-fade-rise">
      Fill in your <em>own blanks.</em>
    </h1>
    <p className="cinematic-description animate-fade-rise-delay">
      Create shortcuts for the text, images, and GIFs you reuse.
      <br className="hero-copy-break" /> Type a trigger and press Ctrl + Space.
    </p>
    <HeroShortcutDemo />
    <div className="cinematic-actions animate-fade-rise-delay-2">
      <DownloadButtons variant="hero" />
    </div>
  </section>
);
