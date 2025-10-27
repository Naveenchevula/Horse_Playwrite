# EcoSync Website Test Automation (horseracing-sat)

## 🎯 PROJECT OVERVIEW

Automated testing suite for EcoSync website (`horseracing-stag.td112.net`). This project uses Playwright to run UI tests with a structured configuration and reporting.

## 🚀 QUICK START

### Prerequisites

- Node.js 18+
- npm or yarn
- Git

### Installation

```powershell
# Clone the repository
git clone <repository-url>
cd projects/horse_Auto_Ui

# Install dependencies
npm install

# Install Playwright browsers
npx playwright install
```

### Quick Commands (copy & paste)

```powershell
# 1) Install browsers (one-time)
npx playwright install

# 2) Run all tests (using ecosys config)
#    - From inside the project directory (recommended):
npm test
#    - From the repo root (no need to cd):
npm --prefix projects/ecosys test

# 3) Open UI test runner
npx playwright test --ui --config=projects/horse_Auto_Ui/playwright.config.ts

# 4) Run a specific test file
npx playwright test projects/ecosys/tests/specs/pages/upComingRace-Card.spec.ts

# 5) Run tests by title (grep)
npx playwright test -g "Navigation"

# 6) Control workers
# Current config sets workers=4 in projects/horse_Auto_Ui/playwright.config.ts
npx playwright test --workers=4

# 6a) Headless / Headed
# - Headless is enabled by default in the horse_Auto_Ui config
# - Show browser UI by adding --headed
npx playwright test --config=projects/horse_Auto_Ui/playwright.config.ts --headed

# 7) View HTML report (auto-open is disabled in config)
# - You must run tests first to generate the report
# - From the repo root:
npx playwright show-report projects/horse_Auto_Ui/reports/html-report
# - From inside the horse_Auto_Ui project:
#   cd projects/horse_Auto_Ui
#   npx playwright show-report reports/html-report
```

## 📁 PROJECT STRUCTURE
```
horse_Auto_Ui/
├── tests/
│   └── specs/
│       └── pages/
├── reports/
│   └── html-report/
├── playwright.config.ts
├── package.json
└── tsconfig.json
```

## Notes
- Base URL: `horseracing-stag.td112.net` ([Website](horseracing-stag.td112.net))
- HTML report auto-open: disabled (open manually using the command above)
