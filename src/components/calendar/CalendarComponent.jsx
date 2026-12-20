import { useState, useMemo, useCallback } from 'react';
import {
  format,
  addMonths,
  subMonths,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  isSameMonth,
  isToday,
  parseISO,
  startOfWeek,
  endOfWeek,
  addWeeks,
  subWeeks,
  addDays,
  subDays,
  startOfDay,
  differenceInCalendarDays,
} from 'date-fns';
import { fr } from 'date-fns/locale';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Search,
  X,
  Lock,
  Sparkles,
  Users,
  CalendarPlus,
  Copy,
  Download,
  Filter,
  Globe,
} from 'lucide-react';
import {
  CATEGORIES,
  getCategoryStyle,
  getCategoryDot,
  isTerritoryEvent,
} from '../../lib/constants';
import { downloadCalendarIcs, getGlobalIcsUrl } from '../../lib/calendarExport';
import { useToast } from '../../contexts/ToastContext';

const getDateKey = (date) => format(date, 'yyyy-MM-dd');

export default function CalendarComponent({
  events,
  isAdmin = false,
  isMember = false,
  publicCountsMap = {},
  onEventClick,
}) {
  const { addToast } = useToast();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [view, setView] = useState('month'); // 'month' | 'week' | 'day' | 'agenda'
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [visibilityFilter, setVisibilityFilter] = useState('all'); // 'all' | 'private' | 'public'
  const [showTerritory, setShowTerritory] = useState(false);
  const [showFiltersMobile, setShowFiltersMobile] = useState(false);
  const [showSubscribeModal, setShowSubscribeModal] = useState(false);

  const territoryCount = useMemo(
    () => events.filter((evt) => isTerritoryEvent(evt)).length,
    [events]
  );

  // Filtrage combiné (périmètre + recherche + visibilité + catégories)
  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((evt) => {
      if (!showTerritory && isTerritoryEvent(evt)) {
        return false;
      }
      if (isMember) {
        if (visibilityFilter === 'private' && !evt.is_private) return false;
        if (visibilityFilter === 'public' && evt.is_private) return false;
      }
      if (selectedCategories.length > 0 && !selectedCategories.includes(evt.category)) {
        return false;
      }
      if (q) {
        const haystack = [
          evt.title,
          evt.location,
          evt.description,
          evt.category,
          evt.source_name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [events, showTerritory, isMember, visibilityFilter, selectedCategories, searchQuery]);

  // Groupement des événements par date O(N)
  const eventsByDate = useMemo(() => {
    const map = {};
    filteredEvents.forEach((event) => {
      const start = new Date(event.start_time);
      const end = new Date(event.end_time);
      const startDay = startOfDay(start);
      const endDay = startOfDay(end >= start ? end : start);
      const days =
        differenceInCalendarDays(endDay, startDay) > 7
          ? [startDay]
          : eachDayOfInterval({
              start: startDay,
              end: endDay,
            });

      days.forEach((day) => {
        const key = getDateKey(day);
        if (!map[key]) map[key] = [];
        map[key].push({
          ...event,
          _start: start,
          _end: end,
        });
      });
    });

    Object.values(map).forEach((dayEvents) => {
      dayEvents.sort((a, b) => {
        if (Boolean(a.all_day) !== Boolean(b.all_day)) {
          return a.all_day ? -1 : 1;
        }
        return a._start - b._start;
      });
    });

    return map;
  }, [filteredEvents]);

  const getEventsForDay = useCallback(
    (day) => eventsByDate[getDateKey(day)] || [],
    [eventsByDate]
  );

  const toggleCategory = (cat) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedCategories([]);
    setVisibilityFilter('all');
  };

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || selectedCategories.length > 0 || visibilityFilter !== 'all';

  const handleCopyIcsUrl = async () => {
    const url = getGlobalIcsUrl();
    try {
      await navigator.clipboard.writeText(url);
      addToast('Lien du calendrier (.ics) copié !', 'success');
    } catch {
      addToast(url, 'info');
    }
  };

  const renderEventBadges = (event, compact = false) => {
    const count = publicCountsMap[event.id] || 0;
    const isAi = event.source_type === 'web_ai' || event.source_type === 'gmail_ai';
    return (
      <span className="inline-flex items-center gap-0.5 flex-shrink-0">
        {event.is_private && (
          <Lock size={compact ? 9 : 11} className="opacity-90" title="Réunion interne" />
        )}
        {isAdmin && isAi && (
          <Sparkles size={compact ? 9 : 11} className="opacity-90" title="Import automatique IA" />
        )}
        {count > 0 && (
          <span
            className={`inline-flex items-center gap-0.5 rounded bg-black/15 px-1 ${
              compact ? 'text-[8px]' : 'text-[10px]'
            }`}
            title={`${count} participant(s) annoncé(s)`}
          >
            <Users size={compact ? 8 : 10} />
            {count}
          </span>
        )}
      </span>
    );
  };

  const renderToolbar = () => {
    const dateFormat =
      view === 'month'
        ? 'MMMM yyyy'
        : view === 'week'
          ? "'Semaine du' d MMMM"
          : 'EEEE d MMMM yyyy';

    const next = () => {
      if (view === 'month') setCurrentDate(addMonths(currentDate, 1));
      if (view === 'week') setCurrentDate(addWeeks(currentDate, 1));
      if (view === 'day' || view === 'agenda') setCurrentDate(addDays(currentDate, 1));
    };

    const prev = () => {
      if (view === 'month') setCurrentDate(subMonths(currentDate, 1));
      if (view === 'week') setCurrentDate(subWeeks(currentDate, 1));
      if (view === 'day' || view === 'agenda') setCurrentDate(subDays(currentDate, 1));
    };

    return (
      <div className="border-b border-slate-200 bg-white">
        {/* Ligne 1 : Navigation date + sélecteur de vue */}
        <div className="flex flex-col sm:flex-row justify-between items-center p-2.5 sm:p-4 gap-2.5 sm:gap-4 w-full">
          <div className="flex items-center justify-between w-full sm:w-auto gap-2">
            <div className="flex items-center gap-1 sm:gap-3 flex-grow justify-center sm:justify-start">
              <button
                onClick={prev}
                className="p-1.5 sm:p-2 hover:bg-slate-100 rounded-full transition-colors flex-shrink-0"
                aria-label="Période précédente"
              >
                <ChevronLeft size={18} className="sm:w-5 sm:h-5" aria-hidden="true" />
              </button>
              <h2 className="text-sm sm:text-xl font-bold capitalize text-slate-800 text-center flex-grow sm:w-52 whitespace-nowrap overflow-hidden text-ellipsis px-1">
                {format(currentDate, dateFormat, { locale: fr })}
              </h2>
              <button
                onClick={next}
                className="p-1.5 sm:p-2 hover:bg-slate-100 rounded-full transition-colors flex-shrink-0"
                aria-label="Période suivante"
              >
                <ChevronRight size={18} className="sm:w-5 sm:h-5" aria-hidden="true" />
              </button>
            </div>
            <button
              onClick={() => setCurrentDate(new Date())}
              className="px-2.5 py-1 text-xs sm:text-sm font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors whitespace-nowrap flex-shrink-0"
            >
              Aujourd&apos;hui
            </button>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div
              className="flex bg-slate-100 p-0.5 sm:p-1 rounded-lg flex-grow sm:flex-grow-0 justify-between sm:justify-start"
              role="tablist"
              aria-label="Vue du calendrier"
            >
              {['month', 'week', 'day', 'agenda'].map((v) => (
                <button
                  key={v}
                  role="tab"
                  aria-selected={view === v}
                  onClick={() => setView(v)}
                  className={`px-2 sm:px-3 py-1 sm:py-1.5 text-xs sm:text-sm font-medium rounded-md transition-all whitespace-nowrap flex-1 sm:flex-none text-center ${
                    view === v ? 'bg-white shadow text-blue-600' : 'text-slate-600 hover:text-slate-800'
                  }`}
                >
                  {v === 'month' ? 'Mois' : v === 'week' ? 'Semaine' : v === 'day' ? 'Jour' : 'Agenda'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowSubscribeModal(true)}
              className="p-2 text-slate-600 hover:text-blue-600 bg-slate-100 hover:bg-blue-50 rounded-lg transition-colors flex-shrink-0"
              title="S'abonner / Exporter (.ics)"
              aria-label="S'abonner au calendrier"
            >
              <CalendarPlus size={18} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setShowFiltersMobile((v) => !v)}
              className={`sm:hidden p-2 rounded-lg transition-colors flex-shrink-0 relative ${
                showFiltersMobile || hasActiveFilters
                  ? 'bg-blue-50 text-blue-600'
                  : 'bg-slate-100 text-slate-600'
              }`}
              title="Filtres et recherche"
              aria-label="Filtres et recherche"
            >
              <Filter size={18} aria-hidden="true" />
              {hasActiveFilters && (
                <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-blue-600" />
              )}
            </button>
          </div>
        </div>

        {/* Sélecteur de périmètre (Dunières par défaut / Tout le territoire en 1 clic) */}
        <div className="flex items-center justify-between gap-2 px-2.5 sm:px-4 pb-2.5">
          <div
            className="inline-flex bg-slate-100 p-0.5 rounded-lg text-xs sm:text-sm"
            role="group"
            aria-label="Périmètre géographique"
          >
            <button
              type="button"
              onClick={() => setShowTerritory(false)}
              aria-pressed={!showTerritory}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-md font-medium transition-all whitespace-nowrap ${
                !showTerritory
                  ? 'bg-white shadow-sm text-blue-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MapPin size={13} aria-hidden="true" />
              <span>Dunières</span>
            </button>
            <button
              type="button"
              onClick={() => setShowTerritory(true)}
              aria-pressed={showTerritory}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-md font-medium transition-all whitespace-nowrap ${
                showTerritory
                  ? 'bg-white shadow-sm text-emerald-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Globe size={13} aria-hidden="true" />
              <span>Tout le territoire</span>
              {territoryCount > 0 && (
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                    showTerritory
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  +{territoryCount}
                </span>
              )}
            </button>
          </div>
          {showTerritory && (
            <span className="hidden sm:inline text-xs text-emerald-700 font-medium">
              Haut Pays du Velay inclus
            </span>
          )}
        </div>

        {/* Ligne 2 : Recherche + Filtre visibilité (membres) */}
        <div
          className={`${
            showFiltersMobile ? 'flex' : 'hidden sm:flex'
          } flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 px-3 pb-2.5`}
        >
          <div className="relative flex-grow max-w-md">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher un événement, un lieu..."
              className="w-full pl-9 pr-8 py-1.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Effacer la recherche"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {isMember && (
              <div className="inline-flex bg-slate-100 p-0.5 rounded-lg text-xs">
                {[
                  { id: 'all', label: 'Tous' },
                  { id: 'private', label: '🔒 Internes' },
                  { id: 'public', label: '🌍 Public' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setVisibilityFilter(opt.id)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-all whitespace-nowrap ${
                      visibilityFilter === opt.id
                        ? 'bg-white shadow-sm text-blue-700'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-medium text-blue-600 hover:text-blue-800 underline px-1"
              >
                Réinitialiser ({filteredEvents.length})
              </button>
            )}
          </div>
        </div>

        {/* Ligne 3 : Légende / filtres cliquables par catégorie */}
        <div
          className={`${
            showFiltersMobile ? 'flex' : 'hidden sm:flex'
          } flex-wrap gap-1 sm:gap-1.5 px-3 py-2 border-t border-slate-100 bg-slate-50/80`}
        >
          {CATEGORIES.map((cat) => {
            const active = selectedCategories.includes(cat);
            const dimmed = selectedCategories.length > 0 && !active;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => toggleCategory(cat)}
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-medium border transition-all ${
                  active
                    ? `${getCategoryStyle(cat)} ring-2 ring-offset-1 ring-blue-500`
                    : dimmed
                      ? 'bg-white text-slate-400 border-slate-200 opacity-60 hover:opacity-100'
                      : `${getCategoryStyle(cat)} hover:opacity-90`
                }`}
                title={`Filtrer par ${cat}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full bg-current opacity-80`} />
                {cat}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderMonth = () => {
    const monthStart = startOfMonth(currentDate);
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart, { weekStartsOn: 1 });
    const endDate = endOfWeek(monthEnd, { weekStartsOn: 1 });
    const days = eachDayOfInterval({ start: startDate, end: endDate });

    return (
      <div className="flex-grow flex flex-col min-h-0">
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
          {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((day) => (
            <div
              key={day}
              className="py-2 text-center text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wider"
            >
              {day}
            </div>
          ))}
        </div>
        <div
          className={`flex-grow grid grid-cols-7 ${
            days.length > 35 ? 'grid-rows-6' : 'grid-rows-5'
          }`}
        >
          {days.map((day) => {
            const dayEvents = getEventsForDay(day);
            const isCurrMonth = isSameMonth(day, monthStart);
            const isToDay = isToday(day);

            return (
              <div
                key={day.toString()}
                className={`min-h-[60px] sm:min-h-[92px] border-b border-r border-slate-200 p-0.5 sm:p-1.5 cursor-pointer transition-colors flex flex-col ${
                  !isCurrMonth ? 'bg-slate-50/70 text-slate-400' : 'bg-white'
                } hover:bg-slate-50`}
                onClick={() => {
                  setCurrentDate(day);
                  setView('day');
                }}
                role="button"
                aria-label={`${format(day, 'd MMMM yyyy', { locale: fr })}, ${dayEvents.length} événement${dayEvents.length !== 1 ? 's' : ''}`}
              >
                <div className="flex justify-end mb-0.5 sm:mb-1">
                  <span
                    className={`w-5 h-5 sm:w-6 sm:h-6 flex items-center justify-center text-[10px] sm:text-xs rounded-full ${
                      isToDay ? 'bg-blue-600 text-white font-bold' : 'font-medium'
                    }`}
                  >
                    {format(day, 'd')}
                  </span>
                </div>
                <div className="space-y-0.5 sm:space-y-1 overflow-y-auto max-h-[48px] sm:max-h-[82px] no-scrollbar">
                  {dayEvents.slice(0, 3).map((event) => (
                    <div
                      key={event.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onEventClick && onEventClick(event);
                      }}
                      className={`text-[9px] sm:text-[11px] px-1 sm:px-1.5 py-0.5 rounded font-medium flex items-center justify-between gap-1 ${getCategoryStyle(
                        event.category
                      )} ${event.status === 'pending' ? 'opacity-65 border-dashed border' : ''}`}
                    >
                      <span className="truncate">{event.title}</span>
                      {renderEventBadges(event, true)}
                    </div>
                  ))}
                  {dayEvents.length > 3 && (
                    <div className="text-[9px] sm:text-[11px] text-slate-500 font-semibold text-center">
                      +{dayEvents.length - 3} autre{dayEvents.length - 3 > 1 ? 's' : ''}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderAgenda = () => {
    const startOfCurrent = startOfDay(currentDate);
    const upcomingEvents = filteredEvents
      .filter((e) => new Date(e.end_time) >= startOfCurrent)
      .sort((a, b) => new Date(a.start_time) - new Date(b.start_time));

    const grouped = {};
    upcomingEvents.forEach((e) => {
      const d = format(new Date(e.start_time), 'yyyy-MM-dd');
      if (!grouped[d]) grouped[d] = [];
      grouped[d].push(e);
    });
    const dates = Object.keys(grouped).sort();

    return (
      <div className="flex-grow overflow-y-auto p-4 space-y-6">
        {dates.length === 0 ? (
          <div className="text-center text-slate-500 py-12">
            Aucun événement trouvé à partir de cette date.
          </div>
        ) : (
          dates.slice(0, 40).map((dateStr) => {
            const date = parseISO(dateStr);
            const dayEvents = grouped[dateStr];
            return (
              <div key={dateStr} className="flex flex-col sm:flex-row gap-3 sm:gap-4">
                <div className="w-28 flex-shrink-0 pt-1">
                  <div className="text-xs text-slate-500 uppercase font-semibold">
                    {format(date, 'MMM yyyy', { locale: fr })}
                  </div>
                  <div className={`text-2xl sm:text-3xl font-bold ${isToday(date) ? 'text-blue-600' : 'text-slate-800'}`}>
                    {format(date, 'dd')}
                  </div>
                  <div className="text-sm text-slate-500 capitalize">
                    {format(date, 'EEEE', { locale: fr })}
                  </div>
                </div>
                <div className="flex-grow space-y-3 border-l-2 border-slate-100 pl-4">
                  {dayEvents.map((event) => {
                    const rsvpCount = publicCountsMap[event.id] || 0;
                    return (
                      <div
                        key={event.id}
                        onClick={() => onEventClick && onEventClick(event)}
                        className="p-3.5 rounded-xl border border-slate-200 cursor-pointer hover:shadow-md transition-shadow bg-white relative overflow-hidden"
                      >
                        <div
                          className={`absolute left-0 top-0 bottom-0 w-1.5 ${getCategoryDot(event.category)}`}
                        />
                        <div className="pl-2">
                          <div className="flex flex-wrap justify-between items-start gap-2 mb-1.5">
                            <h4 className="font-bold text-base sm:text-lg text-slate-800 flex items-center gap-2">
                              {event.is_private && (
                                <Lock size={15} className="text-orange-600 flex-shrink-0" title="Réunion interne" />
                              )}
                              <span>{event.title}</span>
                            </h4>
                            <div className="flex items-center gap-1.5">
                              {isAdmin && event.status === 'pending' && (
                                <span className="px-2 py-0.5 text-xs bg-yellow-100 text-yellow-800 rounded-full font-medium">
                                  En attente
                                </span>
                              )}
                              {event.source_name && (
                                <span className="px-2 py-0.5 text-[11px] bg-slate-100 text-slate-600 rounded-full">
                                  {event.source_name}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600">
                            <div className="flex items-center gap-1">
                              <Clock size={14} className="text-slate-400" aria-hidden="true" />
                              {event.all_day
                                ? 'Toute la journée'
                                : `${format(new Date(event.start_time), 'HH:mm')} - ${format(
                                    new Date(event.end_time),
                                    'HH:mm'
                                  )}`}
                            </div>
                            {event.location && (
                              <div className="flex items-center gap-1">
                                <MapPin size={14} className="text-slate-400" aria-hidden="true" />
                                {event.location}
                              </div>
                            )}
                            {rsvpCount > 0 && (
                              <div className="flex items-center gap-1 text-blue-600 font-medium">
                                <Users size={14} aria-hidden="true" />
                                {rsvpCount} participant{rsvpCount > 1 ? 's' : ''}
                              </div>
                            )}
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-block px-2 py-0.5 text-xs rounded font-medium ${getCategoryStyle(
                                event.category
                              )}`}
                            >
                              {event.category}
                            </span>
                            {event.price && (
                              <span className="inline-block px-2 py-0.5 text-xs rounded font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                                {event.price}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    );
  };

  const renderTimeGrid = (days) => {
    const hours = Array.from({ length: 18 }, (_, i) => i + 7); // 7h -> 24h
    const hasAnyAllDay = days.some((d) => getEventsForDay(d).some((e) => e.all_day));

    return (
      <div className="flex-grow flex flex-col overflow-y-auto relative bg-white">
        {/* En-tête des jours */}
        <div className="sticky top-0 z-20 bg-white border-b border-slate-200">
          <div className="flex">
            <div className="w-14 sm:w-16 flex-shrink-0 border-r border-slate-200 bg-slate-50" />
            {days.map((day) => (
              <div
                key={day.toString()}
                className="flex-1 text-center py-2 border-r border-slate-200 bg-slate-50 min-w-0"
              >
                <div className="text-[11px] text-slate-500 uppercase font-medium">
                  {format(day, 'EEE', { locale: fr })}
                </div>
                <div className={`text-base sm:text-lg font-bold ${isToday(day) ? 'text-blue-600' : 'text-slate-800'}`}>
                  {format(day, 'd')}
                </div>
              </div>
            ))}
          </div>

          {/* Bandeau "Toute la journée" */}
          {hasAnyAllDay && (
            <div className="flex border-t border-slate-200 bg-slate-50/70">
              <div className="w-14 sm:w-16 flex-shrink-0 border-r border-slate-200 px-1 py-1.5 text-[10px] text-slate-500 text-right font-medium">
                Journée
              </div>
              {days.map((day) => {
                const allDayEvents = getEventsForDay(day).filter((e) => e.all_day);
                return (
                  <div
                    key={`allday-${day.toString()}`}
                    className="flex-1 border-r border-slate-200 p-1 space-y-1 min-w-0"
                  >
                    {allDayEvents.map((ev) => (
                      <div
                        key={ev.id}
                        onClick={() => onEventClick && onEventClick(ev)}
                        className={`text-[10px] sm:text-xs px-1.5 py-0.5 rounded font-medium cursor-pointer flex items-center justify-between gap-1 ${getCategoryStyle(
                          ev.category
                        )}`}
                      >
                        <span className="truncate">{ev.title}</span>
                        {renderEventBadges(ev, true)}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Grille horaire */}
        <div className="flex relative">
          <div className="w-14 sm:w-16 flex-shrink-0 border-r border-slate-200 bg-slate-50">
            {hours.map((hour) => (
              <div key={hour} className="h-14 border-b border-slate-200 text-right pr-2 text-[11px] text-slate-500 relative">
                <span className="absolute -top-2 right-1.5 bg-slate-50 px-1">{hour}:00</span>
              </div>
            ))}
          </div>

          <div className="flex-1 flex relative">
            {days.map((day) => {
              const timedEvents = getEventsForDay(day).filter((e) => !e.all_day);
              const columns = [];

              timedEvents.forEach((event) => {
                const start = new Date(event.start_time).getTime();
                const end = new Date(event.end_time).getTime();
                let placed = false;
                for (let i = 0; i < columns.length; i++) {
                  const colLastEvent = columns[i][columns[i].length - 1];
                  if (colLastEvent.end <= start) {
                    columns[i].push({ event, start, end, col: i });
                    placed = true;
                    break;
                  }
                }
                if (!placed) {
                  columns.push([{ event, start, end, col: columns.length }]);
                }
              });

              const totalCols = columns.length || 1;
              const flatPositioned = columns.flat();

              return (
                <div key={day.toString()} className="flex-1 relative border-r border-slate-200 min-w-0">
                  {hours.map((hour) => (
                    <div key={hour} className="h-14 border-b border-slate-100" />
                  ))}

                  {flatPositioned.map((pos) => {
                    const { event, col } = pos;
                    const start = new Date(event.start_time);
                    const end = new Date(event.end_time);
                    const startHour = start.getHours() + start.getMinutes() / 60;
                    const endHour = end.getHours() + end.getMinutes() / 60;

                    if (startHour >= 25 || endHour <= 7) return null;

                    const top = Math.max(0, (startHour - 7) * 56);
                    const height = Math.max(
                      24,
                      (Math.min(endHour > startHour ? endHour : startHour + 1, 25) -
                        Math.max(startHour, 7)) *
                        56
                    );
                    const widthPct = 100 / totalCols;
                    const leftPct = col * widthPct;

                    return (
                      <div
                        key={event.id}
                        onClick={() => onEventClick && onEventClick(event)}
                        className={`absolute rounded p-1 text-[10px] sm:text-xs overflow-hidden cursor-pointer shadow-sm hover:shadow-md transition-shadow border border-white ${getCategoryStyle(
                          event.category
                        )} ${event.status === 'pending' ? 'opacity-70 border-dashed border-2' : ''}`}
                        style={{
                          top: `${top}px`,
                          height: `${height}px`,
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                          zIndex: 5,
                        }}
                        role="button"
                        aria-label={`${event.title} de ${format(start, 'HH:mm')} à ${format(end, 'HH:mm')}`}
                      >
                        <div className="font-bold truncate flex items-center justify-between gap-1">
                          <span className="truncate">{event.title}</span>
                          {renderEventBadges(event, true)}
                        </div>
                        <div className="truncate opacity-90">
                          {format(start, 'HH:mm')} - {format(end, 'HH:mm')}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const renderWeek = () => {
    const startDate = startOfWeek(currentDate, { weekStartsOn: 1 });
    const endDate = endOfWeek(currentDate, { weekStartsOn: 1 });
    const days = eachDayOfInterval({ start: startDate, end: endDate });
    return renderTimeGrid(days);
  };

  const renderDay = () => renderTimeGrid([currentDate]);

  return (
    <div className="h-full flex flex-col bg-white min-h-0">
      {renderToolbar()}
      {view === 'month' && renderMonth()}
      {view === 'week' && renderWeek()}
      {view === 'day' && renderDay()}
      {view === 'agenda' && renderAgenda()}

      {showSubscribeModal && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          onClick={() => setShowSubscribeModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="ics-subscribe-title"
        >
          <div
            className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 id="ics-subscribe-title" className="text-lg font-bold text-slate-800">
                S&apos;abonner au calendrier (.ics)
              </h3>
              <button
                onClick={() => setShowSubscribeModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-full"
                aria-label="Fermer"
              >
                <X size={20} />
              </button>
            </div>
            <div className="p-5 space-y-4 text-sm text-slate-600">
              <p>
                Ajoutez automatiquement les événements publics de Dunières dans Google Calendar, Apple Calendrier ou Outlook :
              </p>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                <div className="text-xs font-semibold text-slate-500 uppercase">
                  Lien d&apos;abonnement iCalendar
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={getGlobalIcsUrl()}
                    className="flex-grow px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={handleCopyIcsUrl}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1"
                  >
                    <Copy size={13} /> Copier
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => downloadCalendarIcs(filteredEvents)}
                className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl font-medium flex items-center justify-center gap-2 transition-colors"
              >
                <Download size={16} />
                Télécharger le fichier .ics maintenant
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
