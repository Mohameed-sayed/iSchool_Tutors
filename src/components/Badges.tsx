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
          ? 'bg-[#E6F3FA] text-[#043FAD] border border-[#ACE0FF]'
          : 'bg-[#FFF3E6] text-[#C76316] border border-[#FFCE9E]'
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
      className={`inline-flex items-center gap-1 rounded-md font-semibold ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${
        isOnline
          ? 'bg-[#E2F8FF] text-[#056FEC] border border-[#5CC9FF]'
          : 'bg-[#E6EDF1] text-[#1F2A55] border border-[#B1D1E6]'
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${isOnline ? 'bg-[#05ACFF]' : 'bg-[#597587]'}`} />
      {status}
    </span>
  );
};

export const TutorStatusBadge: React.FC<{ status: TutorStatus }> = ({ status }) => {
  return status === 'active' ? (
    <span className="inline-flex items-center rounded-full bg-[#BCECCA]/50 px-2 py-0.5 text-[11px] font-semibold text-[#0A852D] border border-[#BCECCA]">
      Active
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full bg-[#FFD1D1]/60 px-2 py-0.5 text-[11px] font-semibold text-[#AA1818] border border-[#FFD1D1]">
      Out
    </span>
  );
};
