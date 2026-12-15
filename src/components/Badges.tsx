import React from 'react';
import type { SchoolLanguage, SessionStatus, TutorLanguage, TutorStatus } from '../types';

export const LanguageBadge: React.FC<{ language: TutorLanguage | SchoolLanguage; compact?: boolean }> = ({
  language,
  compact = false,
}) => {
  const isEn = language === 'EN' || language === 'English';
  const label = isEn ? 'EN' : 'AR';
  return (
    <span
      className={`inline-flex items-center rounded-md font-bold tracking-wide ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${
        isEn
          ? 'bg-blue-50 text-[#043FAD] border border-blue-200/80'
          : 'bg-slate-100 text-slate-700 border border-slate-200'
      }`}
      title={isEn ? 'English' : 'Arabic'}
    >
      {label}
    </span>
  );
};

export const SessionBadge: React.FC<{ status: SessionStatus; compact?: boolean }> = ({ status, compact = false }) => {
  const isOnline = status === 'Online';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 font-semibold text-slate-700 ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${isOnline ? 'bg-[#056FEC]' : 'bg-slate-400'}`} />
      {status}
    </span>
  );
};

export const TutorStatusBadge: React.FC<{ status: TutorStatus }> = ({ status }) => {
  return status === 'active' ? (
    <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
      Active
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 border border-rose-200">
      Out
    </span>
  );
};
