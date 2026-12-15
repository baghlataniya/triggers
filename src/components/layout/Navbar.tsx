import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Zap, Menu, X, ArrowRight } from 'lucide-react';
import { Button } from '../ui/Button';
import { useAuth } from '../../context/auth';

export const Navbar: React.FC = () => {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navigate = useNavigate();
  const { user } = useAuth();

  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 20) {
        setScrolled(true);
      } else {
        setScrolled(false);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <motion.header
      initial={{ y: -20, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      className={`fixed top-0 left-0 right-0 z-40 transition-all duration-300 ${
        scrolled
          ? 'bg-pearl/80 backdrop-blur-xl border-b border-silver-border/80 shadow-sm py-3.5'
          : 'bg-transparent py-5'
      }`}
    >
      <div className="max-w-7xl mx-auto px-6 lg:px-12 flex items-center justify-between">
        {/* Brand Logo */}
        <Link
          to="/"
          className="flex items-center gap-2.5 text-primary-text group focus:outline-none"
        >
          <div className="w-8 h-8 rounded-lg bg-primary-btn text-white flex items-center justify-center shadow-soft transition-transform duration-200 group-hover:scale-105">
            <Zap className="w-4 h-4 fill-white text-white" />
          </div>
          <span className="font-semibold text-lg tracking-tight text-primary-text">
            Trigger<span className="text-secondary-text font-normal">X</span>
          </span>
        </Link>

        {/* Desktop Nav Links */}
        <nav className="hidden md:flex items-center gap-8 text-sm">
          <button
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="text-secondary-text hover:text-primary-text transition-colors font-medium py-1"
          >
            Home
          </button>
          <button
            onClick={() => scrollToSection('features')}
            className="text-secondary-text hover:text-primary-text transition-colors font-medium py-1"
          >
            Features
          </button>
          <button
            onClick={() => scrollToSection('how-it-works')}
            className="text-secondary-text hover:text-primary-text transition-colors font-medium py-1"
          >
            How It Works
          </button>
          <button
            onClick={() => scrollToSection('about')}
            className="text-secondary-text hover:text-primary-text transition-colors font-medium py-1"
          >
            About
          </button>
          <button
            onClick={() => scrollToSection('contact')}
            className="text-secondary-text hover:text-primary-text transition-colors font-medium py-1"
          >
            Contact
          </button>
        </nav>

        {/* Action Buttons */}
        <div className="hidden md:flex items-center gap-3">
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate(user ? '/' : '/signup')}
            icon={<ArrowRight className="w-3.5 h-3.5" />}
            iconPosition="right"
          >
            {user ? 'Open dashboard' : 'Get Started'}
          </Button>
          {!user && (
            <button
              onClick={() => navigate('/login')}
              className="text-sm font-medium text-secondary-text hover:text-primary-text transition-colors px-3 py-1.5"
            >
              Sign In
            </button>
          )}
        </div>

        {/* Mobile Hamburger Button */}
        <div className="flex md:hidden items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </Button>
        </div>
      </div>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="md:hidden bg-white/95 backdrop-blur-xl border-b border-silver-border px-6 py-5 flex flex-col gap-4 shadow-modal"
          >
            <div className="flex flex-col gap-3 text-sm">
              <button
                onClick={() => {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  setMobileMenuOpen(false);
                }}
                className="text-left py-2 font-medium text-primary-text"
              >
                Home
              </button>
              <button
                onClick={() => scrollToSection('features')}
                className="text-left py-2 font-medium text-secondary-text hover:text-primary-text"
              >
                Features
              </button>
              <button
                onClick={() => scrollToSection('how-it-works')}
                className="text-left py-2 font-medium text-secondary-text hover:text-primary-text"
              >
                How It Works
              </button>
              <button
                onClick={() => scrollToSection('about')}
                className="text-left py-2 font-medium text-secondary-text hover:text-primary-text"
              >
                About
              </button>
              <button
                onClick={() => scrollToSection('contact')}
                className="text-left py-2 font-medium text-secondary-text hover:text-primary-text"
              >
                Contact
              </button>
            </div>
            <div className="pt-3 border-t border-silver-border flex flex-col gap-2">
              {!user && (
                <Button
                  variant="outline"
                  className="w-full justify-center"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    navigate('/login');
                  }}
                >
                  Sign In
                </Button>
              )}
              <Button
                variant="primary"
                className="w-full justify-center"
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate(user ? '/' : '/signup');
                }}
                icon={<ArrowRight className="w-3.5 h-3.5" />}
                iconPosition="right"
              >
                {user ? 'Open dashboard' : 'Get Started'}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.header>
  );
};
