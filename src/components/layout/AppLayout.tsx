import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { CommandPaletteModal } from '../modals/CommandPaletteModal';
import { CreateAutomationModal } from '../modals/CreateAutomationModal';
import { ActivityDetailModal } from '../modals/ActivityDetailModal';
import { HelpModal } from '../modals/HelpModal';
import { ToastContainer } from '../ui/Toast';
import { AnimatePresence, motion } from 'framer-motion';

export const AppLayout: React.FC = () => {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  return (
    <div className="flex h-screen bg-[#0A0909] text-[#F5F0ED] overflow-hidden">
      {/* Desktop Persistent Sidebar */}
      <div className="hidden lg:block h-full shrink-0">
        <Sidebar
          collapsed={desktopCollapsed}
          onToggleCollapse={() => setDesktopCollapsed(!desktopCollapsed)}
        />
      </div>

      {/* Mobile Drawer Sidebar */}
      <AnimatePresence>
        {mobileSidebarOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileSidebarOpen(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="relative z-10 w-72 h-full shadow-2xl"
            >
              <Sidebar onCloseMobile={() => setMobileSidebarOpen(false)} />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col h-full overflow-hidden min-w-0">
        {/* Top Navigation Bar */}
        <Topbar
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenHelp={() => setHelpOpen(true)}
        />

        {/* Scrollable Main Content Container */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 bg-[#0A0909] bg-halftone-subtle min-w-0">
          <Outlet />
        </main>
      </div>

      {/* Global Modals & Notifications */}
      <CommandPaletteModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
      <CreateAutomationModal />
      <ActivityDetailModal />
      <HelpModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} />
      <ToastContainer />
    </div>
  );
};
