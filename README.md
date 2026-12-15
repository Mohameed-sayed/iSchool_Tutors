# iSchool_Tutors

## Tutor–School Assignment Board

A lightweight, local-first web application built with **React + Vite + TypeScript + Tailwind CSS + @dnd-kit + SheetJS** for managing tutor-to-school assignments in Egypt. Replaces messy Excel workflows while keeping full Excel import/export compatibility.

---

## Features

- **Local-First Persistence**: Automatically saves all changes to `localStorage` and mirrors to `IndexedDB` (no backend required).
- **Excel Import with Preview**:
  - Reads `All tutors Data`, `I2S 20252026 Tutors optimizatio`, `Full timers`, `Available Full timers Tutors`, `Quality Scheduele`, and `I2S - 20262027 Schools needed t`.
  - Automatically merges multi-row school entries (empty `School Name` rows such as *Royalty Language School* and *Royal Kings School* Online sub-groups).
  - Extracts `T-####` IDs via regex regardless of order, fuzzy-matches ID-less tutor names, and parses `( Support this week 20/9 )` / `( Support this Wed, Thurs (23,24) )` notes into Support roles + dates.
  - Opens an **Import Preview** screen to fix fuzzy matches, adjust Support weekdays/dates, or skip rows before applying.
- **Assignment Board**:
  - Searchable & filterable **Tutor Pool** sidebar (`EN`/`AR`, Unassigned/Assigned/Support-only, Active/Out).
  - **School Cards** in horizontal **Columns** or **Grid** view with **Main Tutors** (solid) and **Support Tutors** (dashed) drop zones.
  - Drag tutors from the pool to assign (multiple schools allowed for Support), drag between schools to move, drag back to the pool to unassign, or click any chip to edit role, dates, sub-group, or notes.
  - **Undo / Redo** (`Ctrl+Z` / `Ctrl+Y`) across all edits.
- **Smart Warnings Panel** (non-blocking):
  - Double-booked tutor on overlapping days/dates across schools
  - Language mismatch between tutor (`EN`/`AR`) and school (`English`/`Arabic`)
  - Under-staffed or over-staffed school vs `neededTutors`
  - Tutor marked `out` but assigned
  - School start date passed with 0 Main tutors
  - Items flagged `Needs Review` from Excel import
- **Other Views**:
  - **Tutors Table**: Inline editing, add/delete, multi-select bulk actions.
  - **Schools Table**: Inline editing, add/delete, multi-select bulk actions.
  - **Calendar / Week View**: Tutor × Day matrix for any week with drag-and-drop reassignment to another school for a given day.
- **Export / Backup**:
  - **XLSX**: Multi-sheet Excel export (`Schools Assignments`, `Tutors`, `Assignments`) via SheetJS.
  - **JSON / Restore**: Full state export and restore.

---

## How to Run

### Prerequisites
- Node.js 18+ (tested on v22.16.0)

### Start in Development Mode
```bash
npm install
npm run dev
```
Open the URL printed in your terminal (typically `http://localhost:5173`).

### Production Build
```bash
npm run build
npm run preview
```

---

## How to Re-Import a New Excel Workbook

1. Click **Import Excel** in the top bar and select your `.xlsx` / `.xls` workbook (or click **Preview Seed** to inspect the bundled `B2B Main Tutors Database Sheet (1).xlsx`).
2. Review the **Import Preview** summary:
   - Use **Needs Review** to inspect any fuzzy-matched tutor names (without `T-####` IDs) or Support assignments with inferred dates.
   - Pick the correct tutor from the dropdown or toggle Support weekdays/dates directly.
3. Click **Confirm & Load Board**. (You can always press `Ctrl+Z` if you want to revert.)

---

## How to Export

- **Export to Excel (`.xlsx`)**: Click **XLSX** in the top bar to download `Tutor_School_Assignments_YYYY-MM-DD.xlsx` with 3 sheets (`Schools Assignments`, `Tutors`, and `Assignments`).
- **Export JSON Backup**: Click **JSON** to download `tutor_board_backup_YYYY-MM-DD.json`. Click **Restore** anytime to reload a JSON backup.
