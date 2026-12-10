import React from 'react';

export const HowItWorks = () => (
  <section id="how-it-works" className="steps-section">
    <div className="section-shell section-space">
      <div className="section-intro">
        <div>
          <p className="section-kicker">A simpler way to write</p>
          <h2 className="section-title">
            Make it yours.
            <br />
            <span className="serif-muted">In three steps.</span>
          </h2>
        </div>
        <p className="section-description section-copy">
          Your everyday replies, screenshots, and GIFs, ready when you need them.
        </p>
      </div>
      <div className="steps-grid">
        <article className="step-item">
          <span className="step-number" aria-hidden="true">
            01
          </span>
          <h3 className="feature-title">Save a shortcut</h3>
          <p className="muted-text">Pair a short trigger with text, an image, or a GIF.</p>
          <code className="inline-code step-example">/email → you@example.com</code>
        </article>
        <article className="step-item">
          <span className="step-number" aria-hidden="true">
            02
          </span>
          <h3 className="feature-title">Find your place</h3>
          <p className="muted-text">Type the trigger where you want the snippet to go.</p>
          <code className="inline-code step-example">Reach me at /email</code>
        </article>
        <article className="step-item">
          <span className="step-number" aria-hidden="true">
            03
          </span>
          <h3 className="feature-title">Let it expand</h3>
          <p className="muted-text">
            Press Ctrl + Space. Images and GIFs open a preview so you can confirm first.
          </p>
          <div className="step-example">
            <kbd className="keycap">Ctrl</kbd>
            <span className="key-plus">+</span>
            <kbd className="keycap">Space</kbd>
          </div>
        </article>
      </div>
    </div>
  </section>
);
