import React, { useCallback, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  Plus,
  Play,
  Sliders,
  Filter,
  MoreVertical,
  Pencil,
  Trash2,
  Copy,
  Clock,
  Laptop,
  Battery,
  Wifi,
  ExternalLink,
  CheckCircle2,
  Layers,
  LayoutGrid,
  List
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Toggle } from '../components/ui/Toggle';
import { Badge } from '../components/ui/Badge';
import { useAutomations } from '../context/AutomationContext';
import { EMPLOYEE_TEMPLATES } from '../data/employeeTemplates';
import { Automation, TriggerCategory } from '../types';
import { useDismissableMenu } from '../hooks/useDismissableMenu';

export const AutomationsPage: React.FC = () => {
  const { automations, devices, uiMode, toggleAutomation, duplicateAutomation, runAutomation, deleteAutomation, openCreateModal, openEditModal, isLoading, error, refreshData } = useAutomations();
  const [runTargetByAutomation, setRunTargetByAutomation] = useState<Record<string, string>>({});
  const availableDevices = devices.filter((d) => !d.revoked);

  const getTargetDeviceInfo = (aut: Automation) => {
    if (!aut.deviceId) {
      if (aut.deviceRoutingMode === 'all_online') {
        return { label: 'All online devices', state: 'any' as const };
      }
      return { label: 'Most recent active device', state: 'any' as const };
    }
    const dev = devices.find((d) => d.deviceId === aut.deviceId);
    if (!dev) return { label: `${aut.deviceId} (unknown)`, state: 'offline' as const };
    if (dev.revoked) return { label: `${dev.name} (revoked)`, state: 'offline' as const };
    return { label: dev.name, state: dev.status };
  };

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused'>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const closeMenu = useCallback(() => setActiveMenuId(null), []);
  const menuRef = useDismissableMenu<HTMLDivElement>(activeMenuId !== null, closeMenu);

  const categories = ['All', 'Productivity', 'Engineering', 'Focus', 'System', 'Meetings'];

  const getTriggerIcon = (type: TriggerCategory) => {
    switch (type) {
      case 'Time-based':
        return <Clock className="w-3.5 h-3.5 text-[#EAB7A4]" />;
      case 'Application opened':
        return <Laptop className="w-3.5 h-3.5 text-[#EAB7A4]" />;
      case 'Battery threshold':
        return <Battery className="w-3.5 h-3.5 text-[#EAB7A4]" />;
      case 'Network changed':
        return <Wifi className="w-3.5 h-3.5 text-[#EAB7A4]" />;
      case 'Manual trigger':
      default:
        return <Sliders className="w-3.5 h-3.5 text-[#EAB7A4]" />;
    }
  };

  const filtered = automations.filter((a) => {
    const matchesSearch =
      a.name.toLowerCase().includes(search.toLowerCase()) ||
      a.description.toLowerCase().includes(search.toLowerCase()) ||
      a.triggerType.toLowerCase().includes(search.toLowerCase()) ||
      a.triggerDetail.toLowerCase().includes(search.toLowerCase());

    const matchesCategory =
      selectedCategory === 'All' || a.category === selectedCategory;

    const matchesStatus =
      statusFilter === 'all' || a.status === statusFilter;

    return matchesSearch && matchesCategory && matchesStatus;
  });

  const handleDuplicate = async (aut: Automation) => {
    setActiveMenuId(null);
    await duplicateAutomation(aut.id);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#302A28]">
        <div>
          <h2 className="font-editorial-heading text-2xl sm:text-3xl font-bold text-[#F5F0ED] tracking-tight">
            Automations
          </h2>
          <p className="text-xs text-[#A49B97] mt-1">
            Manage, configure, and monitor your intelligent background routines
          </p>
        </div>

        <div className="flex items-center gap-3">
          {/* View toggle */}
          <div className="flex items-center bg-[#141211] border border-[#2B2523] p-1 rounded-xl">
            <button
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === 'grid' ? 'bg-[#262220] text-[#EAB7A4]' : 'text-[#A49B97] hover:text-[#F5F0ED]'
              }`}
              title="Grid view"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === 'list' ? 'bg-[#262220] text-[#EAB7A4]' : 'text-[#A49B97] hover:text-[#F5F0ED]'
              }`}
              title="List view"
            >
              <List className="w-4 h-4" />
            </button>
          </div>

          <Button
            variant="primary"
            size="sm"
            onClick={() => openCreateModal()}
            icon={<Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
            iconPosition="left"
            className="shadow-peach-glow-subtle font-semibold"
          >
            Create automation
          </Button>
        </div>
      </div>

      {/* Employee Quick Templates Strip */}
      {(uiMode === 'simple' || automations.length === 0) && (
        <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-4 shadow-card space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-[#F5F0ED]">Ready-to-Use Employee Templates</h3>
              <p className="text-[11px] text-[#A49B97]">
                Click any template to customize apps, times, and reminders before saving
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {EMPLOYEE_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => openCreateModal(tpl.prefill)}
                className="px-3 py-1.5 rounded-xl bg-[#121111] border border-[#302A28] hover:border-[#EAB7A4]/50 text-xs text-[#F5F0ED] transition-colors text-left"
                title={tpl.summary}
              >
                + {tpl.title}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 bg-[#191716] border border-[#302A28] rounded-2xl p-4 shadow-card">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#A49B97] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search automations by name, trigger or actions..."
            className="w-full pl-9 pr-4 py-2 text-xs rounded-xl border border-[#302A28] bg-[#121111] focus:bg-[#151312] text-[#F5F0ED] placeholder:text-[#6A625E] focus:outline-none focus:ring-1 focus:ring-[#EAB7A4] transition-all"
          />
        </div>

        {/* Categories Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors shrink-0 border ${
                selectedCategory === cat
                  ? 'bg-[#EAB7A4] text-[#0A0909] font-semibold border-[#EAB7A4]'
                  : 'bg-[#141211] text-[#A49B97] border-[#2E2724] hover:text-[#F5F0ED] hover:bg-[#1E1B19]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Status Filter */}
        <div className="flex items-center gap-1 border-t lg:border-t-0 lg:border-l border-[#2B2523] pt-2 lg:pt-0 lg:pl-4 shrink-0 text-xs">
          <button
            onClick={() => setStatusFilter('all')}
            className={`px-2.5 py-1 rounded-md transition-colors ${
              statusFilter === 'all'
                ? 'font-semibold text-[#EAB7A4] bg-[#241E1C]'
                : 'text-[#A49B97] hover:text-[#F5F0ED]'
            }`}
          >
            All ({automations.length})
          </button>
          <span className="text-[#3A3330]">/</span>
          <button
            onClick={() => setStatusFilter('active')}
            className={`px-2.5 py-1 rounded-md transition-colors ${
              statusFilter === 'active'
                ? 'font-semibold text-[#5BA878] bg-[#142318]'
                : 'text-[#A49B97] hover:text-[#F5F0ED]'
            }`}
          >
            Active ({automations.filter((a) => a.status === 'active').length})
          </button>
          <span className="text-[#3A3330]">/</span>
          <button
            onClick={() => setStatusFilter('paused')}
            className={`px-2.5 py-1 rounded-md transition-colors ${
              statusFilter === 'paused'
                ? 'font-semibold text-[#A49B97] bg-[#221F1E]'
                : 'text-[#A49B97] hover:text-[#F5F0ED]'
            }`}
          >
            Paused ({automations.filter((a) => a.status === 'paused').length})
          </button>
        </div>
      </div>

      {/* Grid or List of Automations */}
      {isLoading && automations.length === 0 ? (
        <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-16 text-center space-y-4 shadow-card">
          <div className="w-8 h-8 rounded-full border-2 border-[#EAB7A4] border-t-transparent animate-spin mx-auto" />
          <p className="text-xs text-[#A49B97]">Loading automations from MongoDB...</p>
        </div>
      ) : error && automations.length === 0 ? (
        <div className="bg-[#191716] border border-[#462323] rounded-2xl p-12 text-center space-y-4 shadow-card">
          <div className="w-12 h-12 rounded-2xl bg-[#2B1616] border border-[#462323] flex items-center justify-center mx-auto text-[#E06D6D]">
            <Filter className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-[#F5F0ED]">Failed to load automations</h3>
            <p className="text-xs text-[#E06D6D] max-w-sm mx-auto mt-1">{error}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => refreshData()}>
            Retry Connection
          </Button>
        </div>
      ) : filtered.length > 0 ? (
        viewMode === 'grid' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filtered.map((aut) => {
              const isMenuOpen = activeMenuId === aut.id;
              return (
                <motion.div
                  key={aut.id}
                  layout
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  whileHover={{ y: -3 }}
                  transition={{ duration: 0.2 }}
                  className="bg-[#191716] border border-[#302A28] rounded-2xl p-5 shadow-card hover:shadow-card-hover hover:border-[#EAB7A4]/30 transition-all duration-200 flex flex-col justify-between"
                >
                  <div>
                    {/* Category & Status Switch */}
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-[#A49B97] px-2 py-0.5 rounded-full bg-[#121111] border border-[#2E2724]">
                          {aut.category}
                        </span>
                        <Badge
                          variant={aut.status === 'active' ? 'active' : 'paused'}
                          size="xs"
                          dot={true}
                        >
                          {aut.status === 'active' ? 'Active' : 'Paused'}
                        </Badge>
                      </div>

                      {/* Working Toggle */}
                      <Toggle
                        checked={aut.status === 'active'}
                        onChange={() => toggleAutomation(aut.id)}
                        id={`card-toggle-${aut.id}`}
                        size="sm"
                      />
                    </div>

                    {/* Title & Description */}
                    <h3 className="text-base font-semibold text-[#F5F0ED] mb-1.5 tracking-tight group-hover:text-[#EAB7A4]">
                      {aut.name}
                    </h3>
                    <p className="text-xs text-[#A49B97] leading-relaxed mb-4 line-clamp-2">
                      {aut.description}
                    </p>

                    {/* Trigger and Actions Summary */}
                    <div className="bg-[#121111] border border-[#2B2523] rounded-xl p-3 mb-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#A49B97] flex items-center gap-1.5 font-medium">
                          {getTriggerIcon(aut.triggerType)}
                          Trigger:
                        </span>
                        <span className="font-mono text-[#F5F0ED] truncate max-w-[170px]">
                          {aut.triggerDetail || aut.triggerType}
                        </span>
                      </div>

                      <div className="flex items-start justify-between text-[11px] pt-1.5 border-t border-[#221D1B]">
                        <span className="text-[#A49B97] flex items-center gap-1.5 font-medium shrink-0">
                          <Layers className="w-3.5 h-3.5 text-[#A49B97]" />
                          Actions:
                        </span>
                        <div className="text-right font-mono text-[11px] text-[#EAB7A4] truncate max-w-[170px]">
                          {aut.actions.length} action{aut.actions.length > 1 ? 's' : ''} configured
                        </div>
                      </div>

                      {(() => {
                        const target = getTargetDeviceInfo(aut);
                        return (
                          <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-[#221D1B]">
                            <span className="text-[#A49B97] flex items-center gap-1.5 font-medium shrink-0">
                              <Laptop className="w-3.5 h-3.5 text-[#A49B97]" />
                              Device:
                            </span>
                            <span
                              className={`font-mono truncate max-w-[170px] ${
                                target.state === 'online'
                                  ? 'text-[#5BA878]'
                                  : target.state === 'offline'
                                    ? 'text-[#D99B43]'
                                    : 'text-[#A49B97]'
                              }`}
                            >
                              {target.label}
                              {target.state === 'offline' ? ' (offline)' : ''}
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Footer metadata & buttons */}
                  <div className="pt-3 border-t border-[#262220] flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 text-[#6A625E] text-[11px] font-mono">
                      <span>{aut.runsCount} runs</span>
                      <span>•</span>
                      <span>{aut.lastRun}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {availableDevices.length > 1 && uiMode === 'advanced' && (
                        <select
                          aria-label={`Select target device for ${aut.name}`}
                          value={runTargetByAutomation[aut.id] ?? (aut.deviceId || '')}
                          onChange={(e) =>
                            setRunTargetByAutomation((prev) => ({ ...prev, [aut.id]: e.target.value }))
                          }
                          className="max-w-[110px] px-2 py-1 text-[11px] font-mono rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
                        >
                          <option value="">Auto route</option>
                          {availableDevices.map((d) => (
                            <option key={d.deviceId} value={d.deviceId}>
                              {d.name} ({d.status})
                            </option>
                          ))}
                        </select>
                      )}
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => runAutomation(aut.id, runTargetByAutomation[aut.id] || undefined)}
                        icon={<Play className="w-3 h-3 text-[#EAB7A4]" />}
                        iconPosition="left"
                      >
                        Run
                      </Button>

                      <div ref={isMenuOpen ? menuRef : null} className="relative">
                        <button
                          onClick={() => setActiveMenuId((current) => current === aut.id ? null : aut.id)}
                          className="p-1.5 rounded-lg text-[#A49B97] hover:text-[#F5F0ED] hover:bg-[#262220] transition-colors"
                          aria-label="Options"
                          aria-haspopup="menu"
                          aria-expanded={isMenuOpen}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {isMenuOpen && (
                          <div role="menu" className="absolute right-0 bottom-8 z-30 w-40 rounded-xl bg-[#191716] border border-[#302A28] p-1.5 shadow-modal text-xs space-y-0.5">
                            <button
                              role="menuitem"
                              onClick={() => {
                                openEditModal(aut);
                                setActiveMenuId(null);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[#F5F0ED] hover:bg-[#262220]"
                            >
                              <Pencil className="w-3.5 h-3.5 text-[#EAB7A4]" />
                              <span>Edit</span>
                            </button>
                            <button
                              role="menuitem"
                              onClick={() => handleDuplicate(aut)}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[#F5F0ED] hover:bg-[#262220]"
                            >
                              <Copy className="w-3.5 h-3.5 text-[#A49B97]" />
                              <span>Duplicate</span>
                            </button>
                            <button
                              role="menuitem"
                              onClick={() => {
                                deleteAutomation(aut.id);
                                setActiveMenuId(null);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[#E06D6D] hover:bg-[#2B1616]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        ) : (
          /* Table / List View */
          <div className="bg-[#191716] border border-[#302A28] rounded-2xl overflow-hidden shadow-card divide-y divide-[#262220]">
            {filtered.map((aut) => (
              <div
                key={aut.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#201C1A]/40 transition-colors"
              >
                <div className="flex items-start gap-3.5 flex-1 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#221F1E] border border-[#302A28] flex items-center justify-center shrink-0 mt-0.5">
                    {getTriggerIcon(aut.triggerType)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-semibold text-sm text-[#F5F0ED] truncate">{aut.name}</span>
                      <span className="text-[10px] font-mono text-[#A49B97] px-2 py-0.5 rounded-full bg-[#121111] border border-[#2E2724]">
                        {aut.category}
                      </span>
                    </div>
                    <p className="text-xs text-[#A49B97] line-clamp-1">{aut.description}</p>
                    <div className="text-[11px] font-mono text-[#6A625E] mt-1">
                      {(() => {
                        const target = getTargetDeviceInfo(aut);
                        return `${aut.triggerType} · ${aut.actions.length} action(s) · Target: ${target.label}${
                          target.state === 'offline' ? ' (offline)' : target.state === 'online' ? ' (online)' : ''
                        } · Last run: ${aut.lastRun}`;
                      })()}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  {availableDevices.length > 1 && uiMode === 'advanced' && (
                    <select
                      aria-label={`Select target device for ${aut.name}`}
                      value={runTargetByAutomation[aut.id] ?? (aut.deviceId || '')}
                      onChange={(e) =>
                        setRunTargetByAutomation((prev) => ({ ...prev, [aut.id]: e.target.value }))
                      }
                      className="max-w-[130px] px-2 py-1 text-[11px] font-mono rounded-lg border border-[#302A28] bg-[#121111] text-[#F5F0ED]"
                    >
                      <option value="">Auto route</option>
                      {availableDevices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.name} ({d.status})
                        </option>
                      ))}
                    </select>
                  )}
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => runAutomation(aut.id, runTargetByAutomation[aut.id] || undefined)}
                    icon={<Play className="w-3 h-3 text-[#EAB7A4]" />}
                    iconPosition="left"
                  >
                    Run
                  </Button>
                  <Toggle
                    checked={aut.status === 'active'}
                    onChange={() => toggleAutomation(aut.id)}
                    id={`list-toggle-${aut.id}`}
                    size="sm"
                  />
                  <button
                    onClick={() => openEditModal(aut)}
                    className="p-1.5 rounded-lg text-[#A49B97] hover:text-[#EAB7A4] hover:bg-[#221F1E] transition-colors"
                    title="Edit automation"
                    aria-label={`Edit ${aut.name}`}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => deleteAutomation(aut.id)}
                    className="p-1.5 rounded-lg text-[#6A625E] hover:text-[#E06D6D] hover:bg-[#281818] transition-colors"
                    title="Delete automation"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        /* Empty State */
        <div className="bg-[#191716] border border-[#302A28] rounded-2xl p-12 text-center space-y-4 shadow-card">
          <div className="w-12 h-12 rounded-2xl bg-[#221F1E] border border-[#3A3330] flex items-center justify-center mx-auto text-[#EAB7A4]">
            <Filter className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-[#F5F0ED]">
              No automations match your criteria
            </h3>
            <p className="text-xs text-[#A49B97] max-w-sm mx-auto mt-1">
              Try adjusting your search query, clear filters, or create a brand new workflow automation.
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearch('');
                setSelectedCategory('All');
                setStatusFilter('all');
              }}
            >
              Clear Filters
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => openCreateModal()}
            >
              Create Automation
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AutomationsPage;
