import React, { useState, useEffect, useMemo } from 'react';
import {
  ClipboardCheck, Baby, Activity, Stethoscope, HeartPulse, User,
  ChevronRight, ChevronLeft, AlertCircle, CheckCircle2, MapPin,
  Calendar, ThumbsUp, Save, Info, Printer, FileText, List
} from 'lucide-react';

// --- FIREBASE ---
import { db } from './firebase';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';

// --- PROTOCOL DATA ---
import { SCREENING_PROTOCOLS as PROTOCOLS_0_6 }   from './screeningData_0_6';
import { SCREENING_PROTOCOLS_6_18 as PROTOCOLS_6_18 } from './screeningData_6_18';

// --- DEIC MODULES ---
import DEICCaseSheet      from './DEICCaseSheet';
import DEICReferralSummary from './DEICReferralSummary';
import DEICFollowUp       from './DEICFollowUp';

// ─── Unique ID helper ────────────────────────────────────────────────────────
const generateUniqueId = () => {
  const d = new Date().toISOString().split('T')[0].replace(/-/g, '');
  const r = Math.floor(Math.random() * 65535).toString(16).toUpperCase().padStart(4, '0');
  return `RBSK-${d}-${r}`;
};

// ─── App views ───────────────────────────────────────────────────────────────
//   'survey'   — main RBSK screening form
//   'deic'     — DEIC case sheet (full screen)
//   'followup' — DEIC follow-up tracker tab
const App = () => {
  const [appView, setAppView]       = useState('survey');
  const [deicPrefill, setDeicPrefill] = useState({});

  // ── Form state ────────────────────────────────────────────────────────────
  const [formData, setFormData] = useState({
    surveyId: generateUniqueId(),
    date: new Date().toISOString().split('T')[0],
    district: '', childName: '', dob: '', ageDisplay: '',
    totalMonths: 0, sex: '', residence: '', category: '',
    placeOfBirth: '', newbornScreening: '', hbncVisit: '',
    abnormalityAtBirth: '', everScreened: '', placeOfScreening: [],
    frequencyScreening: '', visibleDefect: '', congenitalDefects: [],
    anemia: '', vitA: '', vitD: '', sam: '', goiter: '',
    skinInfections: '', earInfections: '', rhd: '', asthma: '',
    dentalCaries: '', convulsions: '', visionDiff: '', hearingDiff: '',
    walkingDiff: '', speechDelay: '', learningDelay: '', autism: '',
    adhd: '', behavioral: '', referred: '', referralPlace: '',
    deicConfirmed: '', deicIntervention: '', interventionTypes: [],
    followUp: '', currentStatus: '', freeServices: '', outOfPocket: '',
    parentAwareRBSK: '', parentAwareDEIC: '', satisfaction: '',
    cardAvailable: '', deicVerified: '', gapsIdentified: ''
  });

  const [currentStep, setCurrentStep] = useState(0);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isSaving,    setIsSaving]    = useState(false);
  const [showReferralSummary, setShowReferralSummary] = useState(false);

  // ── Red flag counter ──────────────────────────────────────────────────────
  const redFlagsCount = useMemo(() => {
    let count = 0;
    const activeProtocols = formData.totalMonths > 72 ? PROTOCOLS_6_18 : PROTOCOLS_0_6;
    const universalKeys = [
      'abnormalityAtBirth','visibleDefect','anemia','vitA','vitD','sam','goiter',
      'skinInfections','earInfections','rhd','asthma','dentalCaries','convulsions',
      'visionDiff','hearingDiff','walkingDiff','speechDelay','learningDelay',
      'autism','adhd','behavioral'
    ];
    universalKeys.forEach(k => { if (formData[k] === 'Yes') count++; });
    if (formData.congenitalDefects?.length > 0 && !formData.congenitalDefects.includes('None')) count++;
    activeProtocols.forEach(section => {
      if (formData.totalMonths >= section.ageRange[0] && formData.totalMonths < section.ageRange[1]) {
        if (section.id === 'LD_Checklist') {
          let f = 0, s = 0;
          section.questions.forEach(q => {
            if (formData[q.id] === 'Frequent') f++;
            if (formData[q.id] === 'Sometimes') s++;
          });
          if (f >= 3 || s >= 5) count++;
        } else {
          section.questions.forEach(q => { if (formData[q.id] === q.flagIf) count++; });
        }
      }
    });
    return count;
  }, [formData]);

  // ── Handlers ─────────────────────────────────────────────────────────────
  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    if (type === 'checkbox') {
      const cur = formData[name] || [];
      setFormData(prev => ({
        ...prev,
        [name]: checked ? [...cur, value] : cur.filter(i => i !== value)
      }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
  };
  const setVal = (name, value) => setFormData(prev => ({ ...prev, [name]: value }));

  // ── Age calculation ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!formData.dob) return;
    const birth = new Date(formData.dob);
    const today = new Date();
    let y = today.getFullYear() - birth.getFullYear();
    let m = today.getMonth() - birth.getMonth();
    if (today.getDate() < birth.getDate()) m--;
    if (m < 0) { y--; m += 12; }
    const totalMonths = y * 12 + m;
    const ageDisplay  = y > 0 ? `${y}y ${m}m` : `${m}m`;
    let category = '';
    if (totalMonths <= 1.5)  category = 'Newborn (0–6 weeks)';
    else if (totalMonths <= 72)  category = 'Preschool (6 weeks–6 years)';
    else if (totalMonths <= 216) category = 'School-going (6–18 years)';
    else category = 'Out of Range (> 18 years)';
    setFormData(prev => ({ ...prev, ageDisplay, totalMonths, category }));
  }, [formData.dob]);

  // ── DEIC launch ───────────────────────────────────────────────────────────
  const handleOpenDEIC = () => {
    setDeicPrefill({
      childName:  formData.childName,
      dob:        formData.dob,
      ageDisplay: formData.ageDisplay,
      district:   formData.district,
      sex:        formData.sex,
      surveyId:   formData.surveyId,
    });
    setAppView('deic');
  };

  // ── Submit to Firestore ───────────────────────────────────────────────────
  const handleSubmit = async () => {
    setIsSaving(true);
    try {
      await addDoc(collection(db, 'surveys'), {
        ...formData, redFlagsCount, submittedAt: serverTimestamp()
      });
      setIsSubmitted(true);
      if (redFlagsCount > 0) setShowReferralSummary(true);
    } catch (e) {
      console.error('Survey save error:', e);
      alert('Error saving. Check your internet connection.');
    } finally {
      setIsSaving(false);
    }
  };

  const steps = [
    { title: 'Identity',  icon: User         },
    { title: 'History',   icon: Baby         },
    { title: 'Clinical',  icon: Stethoscope  },
    { title: 'Referral',  icon: HeartPulse   },
    { title: 'Outcome',   icon: ThumbsUp     },
  ];

  const QuestionRow = ({ label, name, options = ['Yes', 'No'] }) => (
    <div className='py-4 border-b border-gray-100 flex flex-col md:flex-row md:items-center justify-between gap-4'>
      <span className='text-gray-700 font-medium'>{label}</span>
      <div className='flex gap-2'>
        {options.map(opt => (
          <button key={opt} onClick={() => setVal(name, opt)}
            className={`px-4 py-2 rounded-xl text-sm font-bold transition-all transform active:scale-95 ${
              formData[name] === opt
                ? 'bg-teal-600 text-white shadow-lg ring-2 ring-teal-200'
                : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
            }`}>
            {opt}
          </button>
        ))}
      </div>
    </div>
  );

  // ════════════════════════════════════════════════════
  // VIEW: DEIC Case Sheet (full screen takeover)
  // ════════════════════════════════════════════════════
  if (appView === 'deic') {
    return <DEICCaseSheet prefillData={deicPrefill} onBack={() => setAppView('survey')} />;
  }

  // ════════════════════════════════════════════════════
  // POST-SUBMISSION SUCCESS SCREEN
  // ════════════════════════════════════════════════════
  if (isSubmitted) {
    return (
      <div className='min-h-screen bg-gray-50 p-6 flex items-center justify-center font-sans'>
        <div className='max-w-md w-full space-y-5'>
          <div className='bg-white rounded-3xl shadow-2xl p-10 text-center'>
            <div className='w-24 h-24 bg-teal-100 text-teal-600 rounded-full flex items-center justify-center mx-auto mb-8'>
              <CheckCircle2 size={56} />
            </div>
            <h2 className='text-3xl font-black text-slate-900 mb-2'>Record Saved</h2>
            <p className='text-slate-500 mb-6 leading-relaxed'>
              Survey for <b>{formData.childName || 'Unnamed'}</b><br />
              <span className='font-mono text-xs text-teal-700'>{formData.surveyId}</span>
            </p>
            <div className='bg-teal-50 rounded-2xl p-5 text-left border border-teal-100 space-y-2 mb-6'>
              <div className='flex justify-between text-sm'><span className='text-teal-700'>Age:</span><span className='font-bold'>{formData.ageDisplay}</span></div>
              <div className='flex justify-between text-sm'><span className='text-teal-700'>Risk Flags:</span><span className={`font-bold ${redFlagsCount > 0 ? 'text-red-600' : 'text-teal-600'}`}>{redFlagsCount}</span></div>
              <div className='flex justify-between text-sm'><span className='text-teal-700'>Category:</span><span className='font-bold text-xs'>{formData.category}</span></div>
            </div>
            <div className='flex gap-3'>
              <button onClick={() => setAppView('followup')}
                className='flex-1 flex items-center justify-center gap-2 bg-slate-100 text-slate-700 py-3 rounded-2xl font-black text-sm hover:bg-slate-200'>
                <List size={16} /> Follow-up
              </button>
              <button onClick={() => window.location.reload()}
                className='flex-1 bg-slate-900 text-white py-3 rounded-2xl font-black text-sm hover:bg-black'>
                New Survey
              </button>
            </div>
          </div>

          {/* Referral summary shown if flags detected */}
          {showReferralSummary && (
            <DEICReferralSummary
              surveyData={formData}
              redFlagsCount={redFlagsCount}
              onOpenDEIC={handleOpenDEIC}
              onDismiss={() => setShowReferralSummary(false)}
            />
          )}

          {/* If no flags, still allow optional DEIC */}
          {!showReferralSummary && redFlagsCount === 0 && (
            <button onClick={handleOpenDEIC}
              className='w-full flex items-center justify-center gap-2 bg-white border border-teal-200 text-teal-700 py-3 rounded-2xl font-black text-sm hover:bg-teal-50 shadow-sm'>
              <FileText size={16} /> Open DEIC Case Sheet (Optional)
            </button>
          )}
        </div>
      </div>
    );
  }

  // ════════════════════════════════════════════════════
  // MAIN SURVEY + FOLLOW-UP TABS
  // ════════════════════════════════════════════════════
  return (
    <div className='min-h-screen bg-[#FDFBF7] pb-24 font-sans text-slate-800'>

      {/* ── Top Nav with tabs ──────────────────────────────────────────────── */}
      <nav className='bg-white/80 backdrop-blur-md border-b sticky top-0 z-50 shadow-sm'>
        <div className='max-w-4xl mx-auto px-6'>
          <div className='flex items-center justify-between py-4'>
            <div className='flex items-center gap-4'>
              <div className='bg-teal-600 p-2.5 rounded-2xl text-white shadow-lg shadow-teal-100'>
                <ClipboardCheck size={24} />
              </div>
              <div>
                <h1 className='text-xl font-black text-teal-950 tracking-tight leading-none'>RBSK Field Surveyor</h1>
                <p className='text-[10px] font-bold text-slate-400 mt-1 uppercase tracking-widest'>Digital Intervention Hub</p>
              </div>
            </div>
            <div className='flex items-center gap-2'>
              {redFlagsCount > 0 && appView === 'survey' && (
                <div className='flex items-center gap-2 bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-black animate-pulse shadow-lg shadow-red-200'>
                  <AlertCircle size={14} /> {redFlagsCount} FLAGS
                </div>
              )}
              {/* DEIC quick launch — visible once child+DOB filled */}
              {formData.childName && formData.dob && appView === 'survey' && (
                <button onClick={handleOpenDEIC}
                  className='flex items-center gap-2 bg-slate-100 text-slate-600 px-4 py-2 rounded-xl text-xs font-black hover:bg-slate-200 transition-all'
                  title='Open DEIC Case Sheet'>
                  <FileText size={14} /> DEIC
                </button>
              )}
            </div>
          </div>

          {/* Tab strip */}
          <div className='flex gap-1 pb-3'>
            {[
              { id: 'survey',   label: 'RBSK Survey',   icon: ClipboardCheck },
              { id: 'followup', label: 'DEIC Follow-up', icon: List           },
            ].map(tab => (
              <button key={tab.id} onClick={() => setAppView(tab.id)}
                className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-black transition-all ${
                  appView === tab.id ? 'bg-teal-600 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-100'
                }`}>
                <tab.icon size={14} /> {tab.label}
              </button>
            ))}
          </div>
        </div>
      </nav>

      {/* ── Follow-up tab ─────────────────────────────────────────────────── */}
      {appView === 'followup' && (
        <div className='max-w-4xl mx-auto px-4 pt-8'>
          <DEICFollowUp onOpenDEIC={(prefill) => {
            setDeicPrefill(prefill || {});
            setAppView('deic');
          }} />
        </div>
      )}

      {/* ── Survey tab ────────────────────────────────────────────────────── */}
      {appView === 'survey' && (
        <div className='max-w-4xl mx-auto px-4 pt-8'>

          {/* Step progress */}
          <div className='flex justify-between items-center mb-10 overflow-x-auto pb-4 px-2'>
            {steps.map((step, idx) => (
              <div key={step.title} className='flex flex-col items-center min-w-[80px]'>
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-all duration-500 shadow-sm border ${
                  idx <= currentStep ? 'bg-teal-600 text-white border-teal-500 shadow-lg shadow-teal-100 scale-110' : 'bg-white text-slate-300 border-slate-100'
                }`}><step.icon size={22} /></div>
                <span className={`text-[10px] mt-3 font-black uppercase tracking-widest ${idx <= currentStep ? 'text-teal-700' : 'text-slate-300'}`}>{step.title}</span>
              </div>
            ))}
          </div>

          <div className='bg-white rounded-[2.5rem] shadow-xl shadow-slate-200/50 border border-slate-100 p-8 md:p-12 min-h-[550px]'>

            {/* STEP 0: IDENTITY */}
            {currentStep === 0 && (
              <div className='space-y-8'>
                <div className='flex items-start gap-4 p-5 bg-teal-50 rounded-3xl border border-teal-100'>
                  <div className='bg-white p-2 rounded-xl text-teal-600 shadow-sm'><Info size={20} /></div>
                  <div><h3 className='text-teal-900 font-black text-lg'>Identity & Age Profiling</h3><p className='text-teal-700/70 text-sm font-medium'>DOB determines the screening category and required forms.</p></div>
                </div>
                <div className='grid grid-cols-1 md:grid-cols-2 gap-8'>
                  <div className='space-y-2'>
                    <label className='text-xs font-black text-slate-400 uppercase tracking-widest ml-1'>Child's Name / ID</label>
                    <input name='childName' value={formData.childName} onChange={handleChange} placeholder='Enter name'
                      className='w-full px-6 py-4 bg-slate-50 border-transparent rounded-2xl focus:bg-white focus:ring-4 focus:ring-teal-500/10 outline-none border font-bold text-slate-800' />
                  </div>
                  <div className='space-y-2'>
                    <label className='text-xs font-black text-slate-400 uppercase tracking-widest ml-1'>Location</label>
                    <div className='relative'><MapPin className='absolute left-5 top-5 text-slate-400' size={18} />
                      <input name='district' value={formData.district} onChange={handleChange} placeholder='Area details'
                        className='w-full pl-14 pr-6 py-4 bg-slate-50 border-transparent rounded-2xl focus:bg-white focus:ring-4 focus:ring-teal-500/10 outline-none border font-bold text-slate-800' />
                    </div>
                  </div>
                  <div className='space-y-2'>
                    <label className='text-xs font-black text-slate-400 uppercase tracking-widest ml-1'>Date of Birth</label>
                    <div className='flex gap-3'>
                      <div className='relative flex-1'><Calendar className='absolute left-5 top-5 text-slate-400' size={18} />
                        <input type='date' name='dob' value={formData.dob} onChange={handleChange}
                          max={new Date().toISOString().split('T')[0]}
                          className='w-full pl-14 pr-6 py-4 bg-slate-50 border-transparent rounded-2xl focus:bg-white focus:ring-4 focus:ring-teal-500/10 outline-none border font-bold text-slate-800' />
                      </div>
                      {formData.ageDisplay && (
                        <div className='bg-teal-900 px-6 py-4 rounded-2xl flex flex-col items-center justify-center text-white'>
                          <span className='text-[9px] font-black uppercase opacity-60'>Age</span>
                          <span className='text-lg font-black'>{formData.ageDisplay}</span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className='space-y-2'>
                    <label className='text-xs font-black text-slate-400 uppercase tracking-widest ml-1'>Sex</label>
                    <div className='flex gap-2'>
                      {['Male','Female','Other'].map(s => (
                        <button key={s} onClick={() => setVal('sex', s)}
                          className={`flex-1 py-4 rounded-2xl text-sm font-black ${formData.sex === s ? 'bg-teal-600 text-white shadow-lg' : 'bg-slate-50 text-slate-500'}`}>{s}</button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 1: HISTORY */}
            {currentStep === 1 && (
              <div className='space-y-8'>
                {formData.totalMonths <= 12 ? (
                  <div className='bg-orange-50/50 p-8 rounded-[2rem] border border-orange-100 shadow-sm'>
                    <h3 className='text-orange-900 font-black text-xl mb-6 flex items-center gap-3'><Baby size={24} /> Birth History</h3>
                    <QuestionRow label='Place of Birth' name='placeOfBirth' options={['Public','Private','Home']} />
                    <QuestionRow label='Screening at birth?' name='newbornScreening' options={['Yes','No',"Don't Know"]} />
                    <QuestionRow label='ASHA HBNC Visit?' name='hbncVisit' />
                    <QuestionRow label='Abnormality noted at birth?' name='abnormalityAtBirth' />
                  </div>
                ) : (
                  <div className='p-12 text-center text-slate-400 bg-slate-50 rounded-[2rem] border border-dashed'>
                    <p className='font-bold'>Infant history skipped — child is {formData.ageDisplay}.</p>
                  </div>
                )}
                <div className='pt-4'>
                  <h3 className='text-slate-900 font-black text-xl mb-6 flex items-center gap-3'><Activity size={24} /> RBSK History</h3>
                  <QuestionRow label='Ever screened under RBSK?' name='everScreened' options={['Yes','No',"Don't Know"]} />
                  <QuestionRow label='Frequency (12 months)' name='frequencyScreening' options={['Once','Twice','None']} />
                </div>
              </div>
            )}

            {/* STEP 2: CLINICAL */}
            {currentStep === 2 && (
              <div className='space-y-10 overflow-y-auto max-h-[65vh] pr-4'>
                <div className='bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm'>
                  <h3 className='text-slate-900 font-black text-lg mb-6 flex items-center gap-2 uppercase tracking-wide'>
                    <span className='bg-slate-800 text-white px-3 py-1 rounded-lg text-xs'>Part A</span> General Assessment
                  </h3>
                  <QuestionRow label='Any visible congenital defect?' name='visibleDefect' />
                  <div className='grid grid-cols-1 md:grid-cols-2 gap-x-8'>
                    <QuestionRow label='Anemia?' name='anemia' />
                    <QuestionRow label='Vit A deficiency?' name='vitA' />
                    <QuestionRow label='Vit D / Rickets?' name='vitD' />
                    <QuestionRow label='Severe SAM?' name='sam' />
                    <QuestionRow label='Goiter / Thyroid?' name='goiter' />
                  </div>
                </div>
                <div className='bg-teal-50/50 p-8 rounded-[2rem] border-2 border-teal-100/50'>
                  <h3 className='text-teal-900 font-black text-lg mb-2 flex items-center gap-2 uppercase tracking-wide'>
                    <span className='bg-teal-600 text-white px-3 py-1 rounded-lg text-xs'>Part B</span> Age-Specific Protocol
                  </h3>
                  <p className='text-teal-700/60 text-xs font-bold mb-6'>{formData.ageDisplay} · {formData.category}</p>
                  {(formData.totalMonths > 72 ? PROTOCOLS_6_18 : PROTOCOLS_0_6)
                    .filter(s => formData.totalMonths >= s.ageRange[0] && formData.totalMonths < s.ageRange[1])
                    .map(section => (
                      <div key={section.id} className='mb-8'>
                        <h4 className='text-teal-800 font-black text-sm uppercase tracking-widest mb-4 border-b border-teal-200 pb-2'>{section.title}</h4>
                        <div className='grid gap-3'>
                          {section.questions.map(q => {
                            const isFlagged = section.id !== 'LD_Checklist' && formData[q.id] === q.flagIf;
                            return (
                              <div key={q.id} className={`p-4 rounded-2xl border flex flex-col sm:flex-row gap-4 justify-between items-center ${isFlagged ? 'bg-red-50 border-red-200' : 'bg-white border-white shadow-sm'}`}>
                                <p className='text-sm font-bold text-slate-700 flex-1 leading-snug'>{q.text}</p>
                                <div className='flex bg-slate-100 p-1 rounded-xl shrink-0'>
                                  {(q.options || ['Yes','No']).map(opt => (
                                    <button key={opt} onClick={() => setVal(q.id, opt)}
                                      className={`px-4 py-2 rounded-lg text-xs font-black transition-all ${
                                        formData[q.id] === opt
                                          ? isFlagged && opt === q.flagIf ? 'bg-red-500 text-white shadow-lg' : 'bg-teal-600 text-white shadow-lg'
                                          : 'text-slate-400 hover:text-slate-600'
                                      }`}>{opt}</button>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* STEP 3: REFERRAL */}
            {currentStep === 3 && (
              <div className='space-y-10'>
                <div className='border-b border-slate-100 pb-6 mb-4 flex justify-between items-center'>
                  <h3 className='text-2xl font-black text-slate-900 leading-tight'>Referral &<br />DEIC Intervention</h3>
                  <div className='p-4 bg-slate-50 rounded-2xl border border-slate-100 text-center'>
                    <span className='text-[9px] font-black text-slate-400 block uppercase mb-1'>Total Signals</span>
                    <span className={`text-xl font-black ${redFlagsCount > 0 ? 'text-red-600' : 'text-teal-600'}`}>{redFlagsCount}</span>
                  </div>
                </div>
                <div className='space-y-6'>
                  <QuestionRow label='Was the child referred after screening?' name='referred' />
                  {formData.referred === 'Yes' && (
                    <div className='space-y-6 p-8 bg-slate-50 rounded-[2.5rem] border border-slate-100'>
                      <QuestionRow label='Level of Referral' name='referralPlace' options={['PHC','Dist. Hospital','DEIC','Tertiary']} />
                      <QuestionRow label='Diagnosis confirmed at DEIC?' name='deicConfirmed' />
                      <QuestionRow label='Child received intervention?' name='deicIntervention' />
                    </div>
                  )}
                </div>

                {/* DEIC quick launch card */}
                {formData.childName && formData.dob && (
                  <div className='mt-6 p-6 bg-teal-900 text-white rounded-[2rem] flex items-center justify-between gap-6'>
                    <div>
                      <p className='font-black text-sm'>Open DEIC Digital Case Sheet</p>
                      <p className='text-teal-300 text-xs mt-1'>23-page multi-disciplinary evaluation</p>
                    </div>
                    <button onClick={handleOpenDEIC}
                      className='shrink-0 flex items-center gap-2 bg-white text-teal-900 px-6 py-3 rounded-2xl font-black text-sm hover:bg-teal-50 shadow-lg transition-all'>
                      <FileText size={16} /> Open
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* STEP 4: OUTCOME */}
            {currentStep === 4 && (
              <div className='space-y-8'>
                <div className='border-b border-slate-100 pb-6 mb-6'>
                  <h3 className='text-2xl font-black text-slate-900 leading-tight'>Feedback &<br />Verification</h3>
                </div>
                <div className='grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-4'>
                  <QuestionRow label='Services free of cost?' name='freeServices' />
                  <QuestionRow label='Out-of-pocket expense?' name='outOfPocket' />
                </div>
                <div className='bg-slate-950 text-white p-8 rounded-[2.5rem] space-y-6 relative overflow-hidden'>
                  <div className='absolute top-0 right-0 p-8 opacity-10'><ClipboardCheck size={80} /></div>
                  <h4 className='text-teal-400 font-black text-xs uppercase flex items-center gap-2'>
                    <div className='w-2 h-2 rounded-full bg-teal-400'></div> Surveyor Log Entry
                  </h4>
                  <label className='block text-[10px] font-black text-slate-500 uppercase tracking-widest'>Observations & Gaps identified</label>
                  <textarea name='gapsIdentified' value={formData.gapsIdentified} onChange={handleChange}
                    className='w-full bg-white/5 border-none rounded-3xl p-6 text-sm focus:ring-2 focus:ring-teal-500 outline-none h-32 text-slate-100' placeholder='Note systemic gaps...'></textarea>
                </div>
              </div>
            )}

          </div>

          {/* Step navigation */}
          <div className='mt-12 flex justify-between items-center gap-6 px-4'>
            <button onClick={() => setCurrentStep(p => Math.max(p - 1, 0))}
              disabled={currentStep === 0 || isSaving}
              className={`flex items-center gap-3 px-8 py-4 rounded-2xl font-black text-sm uppercase tracking-widest ${currentStep === 0 ? 'text-slate-200 pointer-events-none' : 'text-slate-500 hover:bg-white hover:shadow-sm'}`}>
              <ChevronLeft size={20} /> Back
            </button>

            {currentStep === steps.length - 1 ? (
              <button onClick={handleSubmit} disabled={isSaving}
                className={`flex items-center gap-3 bg-teal-600 text-white px-12 py-5 rounded-[2rem] font-black text-lg shadow-2xl transition-all transform hover:scale-105 active:scale-95 ${isSaving ? 'opacity-50' : 'hover:bg-teal-700'}`}>
                {isSaving ? 'Saving...' : 'Final Submission'} <Save size={24} />
              </button>
            ) : (
              <button onClick={() => setCurrentStep(p => Math.min(p + 1, steps.length - 1))}
                disabled={!formData.dob && currentStep === 0}
                className={`flex items-center gap-3 px-12 py-5 rounded-[2rem] font-black text-lg transition-all shadow-2xl transform hover:scale-105 active:scale-95 ${
                  (!formData.dob && currentStep === 0) ? 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none' : 'bg-teal-600 text-white hover:bg-teal-700 shadow-teal-100'
                }`}>
                Next Phase <ChevronRight size={24} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
