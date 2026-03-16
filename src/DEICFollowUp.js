// DEICFollowUp.js
// Follow-up tracking panel for referred children.
// Fetches deic_cases from Firestore and allows updating follow-up status.

import React, { useState, useEffect } from 'react';
import {
  ClipboardList, Calendar, User, CheckCircle2, Clock,
  AlertTriangle, RefreshCw, Phone, MapPin, Plus, ChevronDown,
  ChevronUp, FileText, Activity, Loader2
} from 'lucide-react';
import { db } from './firebase';
import {
  collection, query, orderBy, getDocs, doc,
  updateDoc, addDoc, serverTimestamp, limit
} from 'firebase/firestore';

const STATUS_CONFIG = {
  'Active – Ongoing Therapy':   { color: 'bg-teal-100 text-teal-800 border-teal-200',  dot: 'bg-teal-500' },
  'Referred Tertiary':          { color: 'bg-blue-100 text-blue-800 border-blue-200',   dot: 'bg-blue-500' },
  'Discharged – Goals Met':     { color: 'bg-green-100 text-green-800 border-green-200', dot: 'bg-green-500' },
  'Lost to Follow-up':          { color: 'bg-red-100 text-red-800 border-red-200',       dot: 'bg-red-500' },
  'Pending First Visit':        { color: 'bg-amber-100 text-amber-800 border-amber-200', dot: 'bg-amber-500' },
  'Deceased':                   { color: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400' },
};

const ALL_STATUSES = Object.keys(STATUS_CONFIG);

const StatusBadge = ({ status }) => {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG['Pending First Visit'];
  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-black ${cfg.color}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
      {status}
    </span>
  );
};

// Inline follow-up note form
const FollowUpNoteForm = ({ caseId, onSaved }) => {
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('');
  const [nextDate, setNextDate] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!note.trim() && !status) return;
    setSaving(true);
    try {
      // Add a note sub-document
      await addDoc(collection(db, 'deic_cases', caseId, 'followup_notes'), {
        note: note.trim(),
        status: status || null,
        nextReviewDate: nextDate || null,
        createdAt: serverTimestamp(),
      });
      // Also update parent doc status/review date if changed
      const updates = {};
      if (status) updates['sum_outcome'] = status;
      if (nextDate) updates['sum_nextReview'] = nextDate;
      if (Object.keys(updates).length) {
        await updateDoc(doc(db, 'deic_cases', caseId), updates);
      }
      setNote(''); setStatus(''); setNextDate('');
      onSaved();
    } catch (e) {
      alert('Error saving note: ' + e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-4 bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-3">
      <p className="text-xs font-black text-slate-500 uppercase tracking-widest">Add Follow-up Note</p>
      <textarea
        value={note}
        onChange={e => setNote(e.target.value)}
        placeholder="Observations from this visit..."
        rows={3}
        className="w-full text-sm bg-white border border-slate-200 rounded-xl px-4 py-3 resize-none focus:ring-2 focus:ring-teal-400 outline-none"
      />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-[10px] font-black text-slate-400 uppercase block mb-1">Update Status</label>
          <select
            value={status}
            onChange={e => setStatus(e.target.value)}
            className="w-full text-xs bg-white border border-slate-200 rounded-xl px-3 py-2.5 font-bold focus:ring-2 focus:ring-teal-400 outline-none"
          >
            <option value="">— No change —</option>
            {ALL_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <label className="text-[10px] font-black text-slate-400 uppercase block mb-1">Next Review Date</label>
          <input
            type="date"
            value={nextDate}
            onChange={e => setNextDate(e.target.value)}
            className="w-full text-xs bg-white border border-slate-200 rounded-xl px-3 py-2.5 font-bold focus:ring-2 focus:ring-teal-400 outline-none"
          />
        </div>
      </div>
      <button
        onClick={handleSave}
        disabled={saving || (!note.trim() && !status)}
        className="w-full bg-teal-600 text-white py-2.5 rounded-xl font-black text-sm disabled:opacity-40 hover:bg-teal-700 transition-all flex items-center justify-center gap-2"
      >
        {saving ? <><Loader2 size={14} className="animate-spin" /> Saving…</> : <><Plus size={14} /> Save Note</>}
      </button>
    </div>
  );
};

// Single case card
const CaseCard = ({ caseDoc, onUpdated }) => {
  const [expanded, setExpanded] = useState(false);
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [notes, setNotes] = useState([]);
  const [notesLoaded, setNotesLoaded] = useState(false);

  const d = caseDoc.data;
  const status = d.sum_outcome || 'Pending First Visit';
  const name = d.deic_childName || 'Unnamed Child';
  const age = d.deic_age || '—';
  const district = d.deic_district || '—';
  const contact = d.deic_contact || null;
  const linkedSurvey = d.rbsk_surveyId || null;
  const nextReview = d.sum_nextReview || null;
  const primaryDx = d.sum_primaryDx || null;
  const savedAt = caseDoc.savedAt;

  const isOverdue = nextReview && new Date(nextReview) < new Date() && status === 'Active – Ongoing Therapy';

  const loadNotes = async () => {
    if (notesLoaded) return;
    try {
      const snap = await getDocs(
        query(collection(db, 'deic_cases', caseDoc.id, 'followup_notes'), orderBy('createdAt', 'desc'), limit(10))
      );
      setNotes(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setNotesLoaded(true);
    } catch (e) {
      console.error('Notes load error:', e);
    }
  };

  const handleExpand = () => {
    setExpanded(v => !v);
    if (!expanded) loadNotes();
  };

  return (
    <div className={`rounded-3xl border transition-all ${isOverdue ? 'border-red-200 bg-red-50/30' : 'border-slate-200 bg-white'} shadow-sm`}>
      {/* Card header */}
      <div className="p-5 flex items-start justify-between gap-4">
        <div className="flex items-start gap-4 flex-1 min-w-0">
          <div className={`shrink-0 w-12 h-12 rounded-2xl flex items-center justify-center font-black text-lg shadow-sm ${
            status === 'Discharged – Goals Met' ? 'bg-green-100 text-green-700' :
            status === 'Lost to Follow-up' ? 'bg-red-100 text-red-700' :
            'bg-teal-100 text-teal-700'
          }`}>
            {name.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="font-black text-slate-900 text-base leading-tight truncate">{name}</h4>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5">
              <span className="text-xs text-slate-500 font-bold flex items-center gap-1"><User size={10} /> {age}</span>
              <span className="text-xs text-slate-500 font-bold flex items-center gap-1"><MapPin size={10} /> {district}</span>
              {linkedSurvey && <span className="text-xs text-teal-600 font-black font-mono">#{linkedSurvey.slice(-8)}</span>}
            </div>
          </div>
        </div>
        <div className="shrink-0 flex flex-col items-end gap-2">
          <StatusBadge status={status} />
          {isOverdue && (
            <span className="text-[10px] font-black text-red-600 flex items-center gap-1">
              <AlertTriangle size={10} /> Review overdue
            </span>
          )}
        </div>
      </div>

      {/* Quick meta row */}
      <div className="px-5 pb-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
        {primaryDx && (
          <span className="text-xs bg-slate-100 text-slate-700 font-bold px-3 py-1.5 rounded-xl">
            Dx: {primaryDx}
          </span>
        )}
        {nextReview && (
          <span className={`text-xs font-bold px-3 py-1.5 rounded-xl flex items-center gap-1 ${isOverdue ? 'bg-red-100 text-red-700' : 'bg-amber-50 text-amber-700'}`}>
            <Calendar size={10} /> Next: {nextReview}
          </span>
        )}
        {contact && (
          <a href={`tel:${contact}`} className="text-xs bg-blue-50 text-blue-700 font-bold px-3 py-1.5 rounded-xl flex items-center gap-1 hover:bg-blue-100">
            <Phone size={10} /> {contact}
          </a>
        )}
        <button
          onClick={handleExpand}
          className="ml-auto text-xs text-slate-500 font-black flex items-center gap-1 hover:text-slate-800 transition-all"
        >
          {expanded ? <><ChevronUp size={14} /> Less</> : <><ChevronDown size={14} /> Details</>}
        </button>
      </div>

      {/* Expanded section */}
      {expanded && (
        <div className="px-5 pb-5 border-t border-slate-100 pt-4 space-y-4">
          {/* Past notes */}
          {notes.length > 0 && (
            <div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">Follow-up History</p>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {notes.map(n => (
                  <div key={n.id} className="bg-slate-50 rounded-xl p-3 border border-slate-100">
                    <div className="flex justify-between items-start gap-2 mb-1">
                      {n.status && <StatusBadge status={n.status} />}
                      {n.nextReviewDate && <span className="text-[10px] text-slate-400 font-bold">Next: {n.nextReviewDate}</span>}
                    </div>
                    {n.note && <p className="text-xs text-slate-700 font-medium">{n.note}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {notesLoaded && notes.length === 0 && (
            <p className="text-xs text-slate-400 font-medium text-center py-2">No follow-up notes yet.</p>
          )}

          {/* Add note toggle */}
          <button
            onClick={() => setShowNoteForm(v => !v)}
            className="flex items-center gap-2 text-teal-700 font-black text-sm hover:text-teal-900 transition-all"
          >
            <Plus size={14} /> {showNoteForm ? 'Cancel' : 'Add Follow-up Note'}
          </button>
          {showNoteForm && (
            <FollowUpNoteForm
              caseId={caseDoc.id}
              onSaved={() => { setShowNoteForm(false); setNotesLoaded(false); loadNotes(); onUpdated(); }}
            />
          )}
        </div>
      )}
    </div>
  );
};

// ─── Main Component ───────────────────────────────────────────────────────────
const DEICFollowUp = ({ onOpenDEIC }) => {
  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');

  const fetchCases = async () => {
    setLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'deic_cases'), orderBy('submittedAt', 'desc'), limit(50))
      );
      setCases(snap.docs.map(d => ({
        id: d.id,
        data: d.data(),
        savedAt: d.data().submittedAt?.toDate?.()?.toLocaleDateString('en-IN') || 'Unknown',
      })));
    } catch (e) {
      console.error('Fetch error:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchCases(); }, []);

  const filtered = cases.filter(c => {
    const matchStatus = filter === 'All' || (c.data.sum_outcome || 'Pending First Visit') === filter;
    const matchSearch = !search ||
      (c.data.deic_childName || '').toLowerCase().includes(search.toLowerCase()) ||
      (c.data.deic_district || '').toLowerCase().includes(search.toLowerCase()) ||
      (c.data.rbsk_surveyId || '').toLowerCase().includes(search.toLowerCase());
    return matchStatus && matchSearch;
  });

  const statusCounts = cases.reduce((acc, c) => {
    const s = c.data.sum_outcome || 'Pending First Visit';
    acc[s] = (acc[s] || 0) + 1;
    return acc;
  }, {});

  const overdueCount = cases.filter(c =>
    c.data.sum_nextReview &&
    new Date(c.data.sum_nextReview) < new Date() &&
    (c.data.sum_outcome || '') === 'Active – Ongoing Therapy'
  ).length;

  return (
    <div className="space-y-6 font-sans">
      {/* Summary strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Total Cases', value: cases.length, icon: ClipboardList, color: 'text-slate-700 bg-slate-100' },
          { label: 'Active Therapy', value: statusCounts['Active – Ongoing Therapy'] || 0, icon: Activity, color: 'text-teal-700 bg-teal-100' },
          { label: 'Overdue Reviews', value: overdueCount, icon: AlertTriangle, color: overdueCount > 0 ? 'text-red-700 bg-red-100' : 'text-slate-400 bg-slate-50' },
          { label: 'Discharged', value: statusCounts['Discharged – Goals Met'] || 0, icon: CheckCircle2, color: 'text-green-700 bg-green-100' },
        ].map(s => (
          <div key={s.label} className={`rounded-2xl p-4 ${s.color} border border-white/50`}>
            <s.icon size={18} className="mb-2 opacity-70" />
            <p className="text-2xl font-black">{s.value}</p>
            <p className="text-xs font-bold opacity-60 uppercase tracking-widest mt-0.5">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Filters + Search */}
      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search by name, district, survey ID…"
          className="flex-1 px-5 py-3 bg-white border border-slate-200 rounded-2xl text-sm font-medium focus:ring-2 focus:ring-teal-400 outline-none"
        />
        <div className="flex gap-2 overflow-x-auto pb-1 sm:pb-0">
          {['All', 'Pending First Visit', 'Active – Ongoing Therapy', 'Discharged – Goals Met', 'Lost to Follow-up'].map(s => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className={`shrink-0 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${filter === s ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
            >
              {s === 'All' ? `All (${cases.length})` : s.split(' – ')[0]}
            </button>
          ))}
        </div>
        <button onClick={fetchCases} className="shrink-0 p-3 bg-slate-100 rounded-2xl text-slate-600 hover:bg-slate-200 transition-all" title="Refresh">
          <RefreshCw size={16} />
        </button>
      </div>

      {/* Case list */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-slate-400">
          <Loader2 size={32} className="animate-spin mb-4" />
          <p className="text-sm font-bold">Loading DEIC cases…</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-slate-300">
          <FileText size={48} className="mb-4 opacity-50" />
          <p className="text-sm font-black text-slate-400">
            {cases.length === 0 ? 'No DEIC cases found. Submit your first case above.' : 'No cases match your filters.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(c => (
            <CaseCard key={c.id} caseDoc={c} onUpdated={fetchCases} />
          ))}
        </div>
      )}

      {/* New case CTA */}
      <div className="mt-6 p-6 bg-teal-900 text-white rounded-[2rem] flex items-center justify-between gap-6">
        <div>
          <p className="font-black">Start a new DEIC evaluation</p>
          <p className="text-teal-300 text-xs mt-1">Complete RBSK survey first, then open case sheet from the results screen</p>
        </div>
        <button
          onClick={onOpenDEIC}
          className="shrink-0 flex items-center gap-2 bg-white text-teal-900 px-6 py-3 rounded-2xl font-black text-sm hover:bg-teal-50 transition-all"
        >
          <Plus size={16} /> New Case
        </button>
      </div>
    </div>
  );
};

export default DEICFollowUp;
