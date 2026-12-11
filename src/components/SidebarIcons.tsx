import React, { useId } from 'react';

interface IconProps {
  className?: string;
}

/**
 * Dashboard -> Home outline icon matching Foto 2
 */
export const DashboardHomeIcon: React.FC<IconProps> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M3.75 10.5L12 3.75L20.25 10.5" />
    <path d="M5.5 9.25V19.25C5.5 19.8023 5.94772 20.25 6.5 20.25H17.5C18.0523 20.25 18.5 19.8023 18.5 19.25V9.25" />
    <path d="M10 20.25V14.75C10 13.6454 10.8954 12.75 12 12.75C13.1046 12.75 14 13.6454 14 14.75V20.25" />
  </svg>
);

/**
 * Penilaian -> Filled presentation chart board with easel legs matching Foto 1 row 1
 */
export const AssessmentBoardIcon: React.FC<IconProps> = ({ className }) => {
  const maskId = useId();
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <defs>
        <mask id={maskId}>
          <rect x="0" y="0" width="24" height="24" fill="white" />
          <path
            d="M7.25 13.25L10.25 10.25L12.75 12.5L16.75 8.5"
            stroke="black"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <path
            d="M14.5 8.5H16.75V10.75"
            stroke="black"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </mask>
      </defs>
      <rect x="2.5" y="3.5" width="19" height="2" rx="1" />
      <rect x="3.5" y="5" width="17" height="11.5" rx="1.75" mask={`url(#${maskId})`} />
      <path
        d="M12 16.5V19.5M9.5 16.5L7.5 20.5M14.5 16.5L16.5 20.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
};

/**
 * Pilihan Jawaban -> Solid circle with crisp checkmark cutout matching Foto 1 row 2
 */
export const AnswerOptionCheckIcon: React.FC<IconProps> = ({ className }) => {
  const maskId = useId();
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <defs>
        <mask id={maskId}>
          <rect x="0" y="0" width="24" height="24" fill="white" />
          <path
            d="M8.25 12.25L10.75 14.75L15.75 9.5"
            stroke="black"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </mask>
      </defs>
      <circle cx="12" cy="12" r="9.5" mask={`url(#${maskId})`} />
    </svg>
  );
};

/**
 * Kelompok Pertanyaan & Pertanyaan -> Solid circle with crisp question mark cutout matching Foto 1 rows 3 & 4
 */
export const QuestionCircleFilledIcon: React.FC<IconProps> = ({ className }) => {
  const maskId = useId();
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <defs>
        <mask id={maskId}>
          <rect x="0" y="0" width="24" height="24" fill="white" />
          <path
            d="M9.6 9.35C9.6 8.05 10.65 7.1 12 7.1C13.35 7.1 14.35 7.95 14.35 9.15C14.35 10.2 13.65 10.8 12.7 11.4C12.1 11.8 11.9 12.2 11.9 13V13.4"
            stroke="black"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <circle cx="11.95" cy="16.15" r="1.05" fill="black" />
        </mask>
      </defs>
      <circle cx="12" cy="12" r="9.5" mask={`url(#${maskId})`} />
    </svg>
  );
};

/**
 * Penilaian Terjadwal -> Stacked deck / layered cards filled icon matching Foto 1 row 5
 */
export const ScheduledDeckIcon: React.FC<IconProps> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <rect x="6.5" y="4" width="11" height="1.8" rx="0.9" />
    <rect x="4.75" y="6.85" width="14.5" height="2" rx="1" />
    <rect x="3" y="9.85" width="18" height="10.15" rx="2.5" />
  </svg>
);

/**
 * Grup Asesment -> Solid filled 3-layer stack matching Foto 1 solid style
 */
export const GroupAssessmentFilledIcon: React.FC<IconProps> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 3.25L3.25 7.75L12 12.25L20.75 7.75L12 3.25Z" />
    <path
      d="M4.2 11.2L3.25 11.75L12 16.25L20.75 11.75L19.8 11.2L12 15.2L4.2 11.2Z"
      stroke="currentColor"
      strokeWidth="0.9"
      strokeLinejoin="round"
    />
    <path
      d="M4.2 15.2L3.25 15.75L12 20.25L20.75 15.75L19.8 15.2L12 19.2L4.2 15.2Z"
      stroke="currentColor"
      strokeWidth="0.9"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Standar Penilaian -> Solid filled award/medal matching Foto 1 solid style
 */
export const StandardAwardFilledIcon: React.FC<IconProps> = ({ className }) => {
  const maskId = useId();
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <defs>
        <mask id={maskId}>
          <rect x="0" y="0" width="24" height="24" fill="white" />
          <circle cx="12" cy="9.5" r="3" fill="black" />
        </mask>
      </defs>
      <circle cx="12" cy="9.5" r="6.5" mask={`url(#${maskId})`} />
      <path d="M8.5 14.8L7.25 21.25L12 18.85L16.75 21.25L15.5 14.8C14.48 15.42 13.28 15.78 12 15.78C10.72 15.78 9.52 15.42 8.5 14.8Z" />
    </svg>
  );
};

/**
 * Kelompok Penilaian -> Solid filled folder with cutout bar matching Foto 1 solid style
 */
export const AssessmentGroupFolderFilledIcon: React.FC<IconProps> = ({ className }) => {
  const maskId = useId();
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <defs>
        <mask id={maskId}>
          <rect x="0" y="0" width="24" height="24" fill="white" />
          <rect x="7" y="13.2" width="10" height="1.7" rx="0.85" fill="black" />
        </mask>
      </defs>
      <path
        d="M3 7C3 5.62 4.12 4.5 5.5 4.5H9.6C10.22 4.5 10.81 4.78 11.2 5.26L12.35 6.65C12.54 6.87 12.82 7 13.12 7H18.5C19.88 7 21 8.12 21 9.5V17.5C21 18.88 19.88 20 18.5 20H5.5C4.12 20 3 18.88 3 17.5V7Z"
        mask={`url(#${maskId})`}
      />
    </svg>
  );
};

/**
 * Konfigurasi -> Solid filled gear with center circle cutout matching Foto 1 solid style
 */
export const ConfigGearFilledIcon: React.FC<IconProps> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M10.42 2.95C10.57 2.39 11.08 2 11.66 2H12.34C12.92 2 13.43 2.39 13.58 2.95L13.97 4.4C14.48 4.54 14.97 4.74 15.42 5L16.72 4.24C17.22 3.95 17.85 4.04 18.26 4.45L18.74 4.93C19.15 5.34 19.24 5.97 18.95 6.47L18.19 7.77C18.45 8.22 18.65 8.71 18.79 9.22L20.24 9.61C20.8 9.76 21.19 10.27 21.19 10.85V11.53C21.19 12.11 20.8 12.62 20.24 12.77L18.79 13.16C18.65 13.67 18.45 14.16 18.19 14.61L18.95 15.91C19.24 16.41 19.15 17.04 18.74 17.45L18.26 17.93C17.85 18.34 17.22 18.43 16.72 18.14L15.42 17.38C14.97 17.64 14.48 17.84 13.97 17.98L13.58 19.43C13.43 19.99 12.92 20.38 12.34 20.38H11.66C11.08 20.38 10.57 19.99 10.42 19.43L10.03 17.98C9.52 17.84 9.03 17.64 8.58 17.38L7.28 18.14C6.78 18.43 6.15 18.34 5.74 17.93L5.26 17.45C4.85 17.04 4.76 16.41 5.05 15.91L5.81 14.61C5.55 14.16 5.35 13.67 5.21 13.16L3.76 12.77C3.2 12.62 2.81 12.11 2.81 11.53V10.85C2.81 10.27 3.2 9.76 3.76 9.61L5.21 9.22C5.35 8.71 5.55 8.22 5.81 7.77L5.05 6.47C4.76 5.97 4.85 5.34 5.26 4.93L5.74 4.45C6.15 4.04 6.78 3.95 7.28 4.24L8.58 5C9.03 4.74 9.52 4.54 10.03 4.4L10.42 2.95ZM12 14.19C13.66 14.19 15 12.85 15 11.19C15 9.53 13.66 8.19 12 8.19C10.34 8.19 9 9.53 9 11.19C9 12.85 10.34 14.19 12 14.19Z"
      transform="translate(0 0.8)"
    />
  </svg>
);
