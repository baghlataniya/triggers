import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Send, CheckCircle2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { getApiBaseUrl } from '../../lib/api';

export const Contact: React.FC = () => {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    subject: '',
    message: ''
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [receiptId, setReceiptId] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const validate = () => {
    const errs: Record<string, string> = {};
    if (!formData.name.trim()) errs.name = 'Please enter your name';
    if (!formData.email.trim()) {
      errs.email = 'Please enter your email address';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      errs.email = 'Please enter a valid email address';
    }
    if (!formData.subject.trim()) errs.subject = 'Please provide a subject';
    if (!formData.message.trim()) errs.message = 'Please provide your message';
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setSubmitError('');
    setIsSubmitting(true);
    try {
      const resp = await fetch(`${getApiBaseUrl()}/system/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
        signal: AbortSignal.timeout(10000)
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.success) {
        throw new Error(json?.error?.message || `Unable to deliver message (HTTP ${resp.status}).`);
      }
      setReceiptId(json.data?.id || '');
      setSubmitted(true);
    } catch (err: any) {
      setSubmitError(err?.message || 'Unable to reach TriggerX backend right now.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = () => {
    setFormData({ name: '', email: '', subject: '', message: '' });
    setSubmitted(false);
    setReceiptId('');
    setSubmitError('');
    setErrors({});
  };

  return (
    <section id="contact" className="py-24 md:py-32 relative bg-pearl border-t border-silver-border">
      <div className="max-w-4xl mx-auto px-6 lg:px-12">
        <div className="text-center space-y-4 mb-16">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="text-xs font-mono uppercase tracking-widest text-secondary-text"
          >
            Get in touch
          </motion.div>
          <motion.h2
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="text-3xl sm:text-4xl font-semibold tracking-tight text-primary-text"
          >
            Let's start a conversation.
          </motion.h2>
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="text-secondary-text text-base max-w-lg mx-auto"
          >
            Have questions about custom automations or enterprise integrations? We'd love to hear from you.
          </motion.p>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
          className="bg-white border border-silver-border rounded-2xl p-8 sm:p-10 shadow-soft"
        >
          {submitted ? (
            <div className="py-12 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-soft-grey border border-silver-border flex items-center justify-center mx-auto text-primary-text">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-semibold text-primary-text">
                Message Recorded
              </h3>
              <p className="text-secondary-text text-sm max-w-md mx-auto leading-relaxed">
                Thank you, <strong className="text-primary-text">{formData.name}</strong>. Your inquiry has been stored securely in TriggerX{receiptId ? ` (Reference: ${receiptId})` : ''}.
              </p>
              <div className="pt-4">
                <Button variant="secondary" size="sm" onClick={handleReset}>
                  Send Another Inquiry
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <label className="block text-xs font-medium text-primary-text mb-2">
                    Your Name
                  </label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="Alex Morgan"
                    className={`w-full px-4 py-2.5 text-sm rounded-xl border bg-pearl/40 focus:bg-white text-primary-text placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-400 transition-all ${
                      errors.name ? 'border-neutral-900 ring-1 ring-neutral-900' : 'border-silver-border'
                    }`}
                  />
                  {errors.name && (
                    <p className="text-[11px] text-neutral-800 font-medium mt-1.5">{errors.name}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-primary-text mb-2">
                    Work Email
                  </label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="alex@company.com"
                    className={`w-full px-4 py-2.5 text-sm rounded-xl border bg-pearl/40 focus:bg-white text-primary-text placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-400 transition-all ${
                      errors.email ? 'border-neutral-900 ring-1 ring-neutral-900' : 'border-silver-border'
                    }`}
                  />
                  {errors.email && (
                    <p className="text-[11px] text-neutral-800 font-medium mt-1.5">{errors.email}</p>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-primary-text mb-2">
                  Subject
                </label>
                <input
                  type="text"
                  value={formData.subject}
                  onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                  placeholder="Automating our customer support escalations"
                  className={`w-full px-4 py-2.5 text-sm rounded-xl border bg-pearl/40 focus:bg-white text-primary-text placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-400 transition-all ${
                    errors.subject ? 'border-neutral-900 ring-1 ring-neutral-900' : 'border-silver-border'
                  }`}
                />
                {errors.subject && (
                  <p className="text-[11px] text-neutral-800 font-medium mt-1.5">{errors.subject}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-primary-text mb-2">
                  Message
                </label>
                <textarea
                  rows={4}
                  value={formData.message}
                  onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                  placeholder="Describe your workflows or questions..."
                  className={`w-full px-4 py-2.5 text-sm rounded-xl border bg-pearl/40 focus:bg-white text-primary-text placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-400 transition-all resize-none ${
                    errors.message ? 'border-neutral-900 ring-1 ring-neutral-900' : 'border-silver-border'
                  }`}
                />
                {errors.message && (
                  <p className="text-[11px] text-neutral-800 font-medium mt-1.5">{errors.message}</p>
                )}
              </div>

              {submitError && (
                <div className="p-3 rounded-xl border border-[#5A2D2B] bg-[#251514] text-[#F5D0CE] text-xs">
                  {submitError}
                </div>
              )}

              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4">
                <span className="text-[11px] text-secondary-text">
                  Delivered directly to TriggerX backend storage
                </span>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={isSubmitting}
                  icon={<Send className="w-3.5 h-3.5" />}
                  iconPosition="right"
                  className="w-full sm:w-auto"
                >
                  {isSubmitting ? 'Sending...' : 'Send Message'}
                </Button>
              </div>
            </form>
          )}
        </motion.div>
      </div>
    </section>
  );
};
