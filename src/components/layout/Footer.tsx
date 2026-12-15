import React from 'react';
import { Link } from 'react-router-dom';
import { Zap, ArrowUp } from 'lucide-react';

export const Footer: React.FC = () => {
  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="bg-pearl border-t border-silver-border py-16 px-6 lg:px-12 text-sm text-secondary-text">
      <div className="max-w-7xl mx-auto">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-10 pb-12 border-b border-silver-border">
          {/* Brand Column */}
          <div className="md:col-span-2 space-y-4">
            <Link to="/" className="inline-flex items-center gap-2.5 text-primary-text">
              <div className="w-7 h-7 rounded-lg bg-primary-btn text-white flex items-center justify-center">
                <Zap className="w-3.5 h-3.5 fill-white" />
              </div>
              <span className="font-semibold text-base tracking-tight text-primary-text">
                Trigger<span className="text-secondary-text font-normal">X</span>
              </span>
            </Link>
            <p className="max-w-sm text-secondary-text text-sm leading-relaxed">
              Create intelligent automations that connect your tools, routines and ideas — all in one beautifully simple workspace.
            </p>
            <div className="text-xs text-secondary-text/80">
              Designed for modern teams seeking effortless productivity.
            </div>
          </div>

          {/* Navigation Links */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold text-primary-text uppercase tracking-wider">
              Navigation
            </h4>
            <ul className="space-y-2 text-sm">
              <li>
                <button
                  onClick={scrollToTop}
                  className="hover:text-primary-text transition-colors text-left"
                >
                  Home
                </button>
              </li>
              <li>
                <button
                  onClick={() => scrollToSection('features')}
                  className="hover:text-primary-text transition-colors text-left"
                >
                  Features
                </button>
              </li>
              <li>
                <button
                  onClick={() => scrollToSection('how-it-works')}
                  className="hover:text-primary-text transition-colors text-left"
                >
                  How It Works
                </button>
              </li>
              <li>
                <button
                  onClick={() => scrollToSection('about')}
                  className="hover:text-primary-text transition-colors text-left"
                >
                  About
                </button>
              </li>
              <li>
                <button
                  onClick={() => scrollToSection('contact')}
                  className="hover:text-primary-text transition-colors text-left"
                >
                  Contact
                </button>
              </li>
            </ul>
          </div>

          {/* Product & Platform */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold text-primary-text uppercase tracking-wider">
              Application
            </h4>
            <ul className="space-y-2 text-sm">
              <li>
                <Link to="/app" className="hover:text-primary-text transition-colors">
                  Dashboard
                </Link>
              </li>
              <li>
                <Link to="/app/automations" className="hover:text-primary-text transition-colors">
                  My Automations
                </Link>
              </li>
              <li>
                <Link to="/app/assistant" className="hover:text-primary-text transition-colors">
                  AI Assistant
                </Link>
              </li>
              <li>
                <Link to="/app/templates" className="hover:text-primary-text transition-colors">
                  Templates
                </Link>
              </li>
              <li>
                <Link to="/app/activity" className="hover:text-primary-text transition-colors">
                  Activity Timeline
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-secondary-text">
          <p>© {new Date().getFullYear()} TriggerX Inc. All rights reserved. Built with precision.</p>
          <div className="flex items-center gap-6">
            <span className="hover:text-primary-text cursor-default">Privacy Policy</span>
            <span className="hover:text-primary-text cursor-default">Terms of Service</span>
            <button
              onClick={scrollToTop}
              className="inline-flex items-center gap-1.5 hover:text-primary-text transition-colors p-1"
              aria-label="Back to top"
            >
              <span>Back to top</span>
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
};
