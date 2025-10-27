# HorseRacing– Test Case Detail Documentation

## 📋 Overview
Tài liệu chi tiết toàn bộ test cases cho dự án HorseRacing, bao gồm smoke tests và page-specific tests.

## 🏗️ Test Architecture
- **Framework**: Playwright
- **Pattern**: Page Object Model (POM)
- **Helpers**: HybridHelpers, SiteConfigHelper, LocatorStrategyManager
- **Execution**: Parallel mode với 4 workers
- **Configuration**: Centralized site configuration

---

## 🚀 Smoke Tests (`tests/specs/smoke/test_smoke.spec.ts`)

### Test 1: Login with vaild credentials
- **ID**: Smoke-001
- **Description**: Login with vaild credentials 
- **Steps**:
  1. Navigate to login page  (`/auth/login`)
  2. Verify user name passowrd & login button 
  3. Enter valid credentials & click on login button 
  4. Verify URL login sucess and Race card page
- **Expected Results**:
  - Race-card  title: "Race Card"
  - Navigation URLs: `/race-card/`, 
  

### Test 2: Main Navigation Flow
- **ID**: Smoke-002
- **Description**: Naviagte through all links
- **Steps**:
  1. Navigate to `Stats`,'Horse','work'
  2. Click on each link / button 
  3. Verify page loading / url / title 
- **Expected Results**:
  - URL changes Base on button click 
  - Navigate by clicking on button stats/horse/ work 
  - page should display title & url based on button clicking 
  - Return to Race card page 
  ### Test 3:Race - Card Page :  Click on Horse Verify redirection & print horse info [upcoming Race card ]
- **ID**: Smoke-003
- **Description**: Naviagte to Horse details page in new tab
- **Steps**:
  1. Scann all Race numbers 
  2. Scann all horse list >> click on each Horse 
  3. print Age , sex & country of origin 
- **Expected Results**:
  - Count all race numbers of current / upcoming Race card  
  - Print/ Scan all Horse name in race 1
  - Click on Each horse & Print Horse info [Horse Name , Age, Sex,    Country of Origin]
  - Repete this for all Race numbers of current/upcoming race card
 ### Test 4: Race - Card Page : Verify dropdown Upcoming Race card Dropdwon
- **ID**: Smoke-004
- **Description**: Verify Upcoming race-card dropdown & choose Each and Verify Race numbers & print Horse 
- **Steps**:
  1. Scann all Dates in dropdown 
  2. Choose one by one from dropdown
  3. for each dropdown Scan Race numbers
  4. for Each Race print horse names 
- **Expected Results**:
  - Scan all upcoming Race dates  & print 
  - Choose option from dropdown [eg oct 16 ] check information avune matched with date 
  - Scan all Race numbers & Click on Each Race number print horse names
  - Repete this for availble Dates in Dropdown list 
  ### Test 5: Race - Card compare horseName, Age, Country of Origin
- **ID**: Smoke-005
- **Description**: Compare Name, Age & country of origin  
- **Steps**:
  1. Race card page Scan table 
  2. Click on each hore 
  3. Redirected to Details page 
  4. Compare Name, Age, Country of Origin
- **Expected Results**:
  - Scan all upcoming Race card runner table
  - Click on each horse & redirected to details page  
  - Scan hore infromation Age , Name, country of origin 
  - Compare with Race-Card & Horse details page [Age, Name, Country of origin]
  - Repete this test for Upcoming Race - card with all race numbers [Race1, Race2, Race3]
