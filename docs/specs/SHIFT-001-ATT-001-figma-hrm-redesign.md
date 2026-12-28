# SHIFT-001 / ATT-001 — Figma HRM Screen Redesign

**Status:** Accepted  
**Date:** 2026-11-24  
**Scope:** Frontend only

## References

- Features: `SHIFT-001`, `ATT-001`, `ATT-002`, `PAYROLL-001`–`PAYROLL-003`, `RBAC-001`–`RBAC-003`.
- Figma: Cloud Bookstore, `SCR-HRM-02 · Lập lịch phân ca làm việc` (`326:6498`) and `SCR-HRM-03 · Điểm danh & Bảng chấm công tổng thể` (`326:6726`).
- Role/data-scope rules: `docs/product/ROLES.md` and `RBAC-002-screen-route-api-enforcement.md`.

## Goal

Use the Figma information hierarchy and interactions at `/hr/shifts` and `/hr/attendance` with the application shell, existing Tailwind primitives, route guards, and shift and attendance APIs.

## Route and access decision

| Route | Navigation | Access | Data shown |
| --- | --- | --- | --- |
| `/hr/shifts` | Visible when the role has access | Admin manages the store roster; Cashier and Inventory see only their own shifts | Store roster for Admin; actor-scoped shifts for non-Admin |
| `/hr/attendance` | Visible when the role has access | Admin manages the aggregate timesheet; Cashier and Inventory use the integrated personal check-in area and see only their own records | Aggregate data for Admin; actor-scoped data for non-Admin |
| `/hr/attendance/personal` | Hidden for every role | Denied for every role; a manually entered URL receives the existing 403 boundary | None |

The personal-attendance feature is not deleted in this slice. Its hidden, denied route remains an intentional temporary permission boundary and can be restored later without reintroducing a navigation item.

## UX design

### `/hr/shifts` — weekly roster

- Retain `MainLayout`, current sidebar, breadcrumb treatment, typography, buttons, focus states, and responsive rules.
- Replace the daily records table with the Figma weekly roster: date/week navigation, store/my-schedule switch, four operational summary cards, three shift rows, staff assignment chips, shortage states, assignment controls, and an alerts panel.
- Admin can use the store schedule, publish the roster, and add staff to an open shift through local UI state. Non-Admin is limited to their own schedule and cannot see other employees' assignments.
- The layout must stack or horizontally scroll only inside the roster container at narrow widths; the page itself must not horizontally scroll.

### `/hr/attendance` — attendance and overall timesheet

- Replace the split Admin/personal pages with one Figma-shaped screen. It includes the actor's current-shift check-in/check-out card, current-period status, operational summary cards, filters, attendance table, and Admin-only administration panels.
- The check-in/check-out buttons submit the signed-in employee’s shift ID to the existing API. The card displays the timestamps returned by the server and the outcome of each request. A shift started yesterday can be checked out within the 24-hour window under BR-ATT-005.
- The table and summary cards use the attendance API. The screen can change the month and status and navigate across results. Admin can filter by employee when granted employee-list access. Cashier and Inventory see their own records. A punch refreshes the table and summary for the active filters.
- `GET /api/hr/attendance` provides the attendance data for a month. The optional `periodKey` accepts `MM/YYYY` or `YYYY-MM` and defaults to the current month in Vietnam. `employeeId`, `status`, `page` and `pageSize` filter and paginate the records. The summary uses all filtered records before pagination. Admin may read store-wide records. Other roles can read only their own records, subject to the `HrAttendance.List` permission.
- The month-close/unlock panels from Figma are present only as non-mutating UI affordances. They must not claim to close, unlock, calculate, or pay a payroll period, because canonical `PAYROLL-001` supports pay per shift only.

## Constraints

- Maintain the existing global design system.
- Do not show screen codes in the UI.
- Display `INCOMPLETE` as `Thiếu chấm công` and leave missing check-in/check-out times blank. Display worked time from the API.
- Use text plus color for statuses, semantic controls, keyboard focus, and responsive layouts at 390px, 768px, and 1440px.
- Update route, navigation, RBAC-policy, fixture, and structure/behavior tests together.

## Acceptance criteria

1. `/hr/shifts` matches the Figma weekly scheduling UX inside the existing application shell and preserves role-scoped visibility.
2. `/hr/attendance` combines current-user check-in with the live role-appropriate timesheet. Punch actions respect their API permissions, disable duplicate submissions while pending, and refresh the signed-in employee’s shifts and the displayed timesheet.
3. `Chấm công cá nhân` is absent from every navigation menu; `/hr/attendance/personal` is denied for Admin, Cashier, and Inventory.
4. Role and API permissions govern the controls and attendance records available to each employee.
5. Focused tests plus the full frontend test, lint, build, and `git diff --check` pass.
