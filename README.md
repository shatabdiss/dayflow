# DayFlow – Activity & Reflection Tracker

A personal space to track your time, organize daily activities, and save meaningful thoughts. Built with Next.js and React.

## 🚀 Live Demo

[Visit DayFlow](YOUR_VERCEL_DEPLOYMENT_URL)

## ✨ Features

- **Activity Timer:** Start, pause, resume, and stop activity timers.
- **Activity Categories:** Track Study, Work, Cooking, Cleaning, Organizing, and Other activities.
- **Custom Activities:** Add custom activity names and descriptions.
- **Daily Summary:** View total tracked hours and time spent on individual activities.
- **Weekly Overview:** Visualize activity trends through a seven-day chart.
- **Activity History:** View all completed activity sessions.
- **Date Filtering:** Filter activity history using start and end dates.
- **Edit Sessions:** Update activity names, categories, descriptions, and session times.
- **Delete Sessions:** Remove completed activity records.
- **CSV Export:** Download activity history as a CSV file.
- **Thoughts & Inspiration:** Save, search, filter, and favourite journal entries.
- **Backup and Restore:** Export a complete JSON backup and merge it into or replace the data in another DayFlow browser profile.

## 🛠️ Technologies Used

- JavaScript
- React
- Next.js
- Tailwind CSS
- Recharts
- Lucide React
- Browser LocalStorage
- Vercel

## 💻 Getting Started

### Prerequisites

- Node.js
- npm

### Installation

1. Clone the repository:

```bash
git clone https://github.com/shatabdiss/activity-time-tracker.git
```

2. Navigate to the project directory:

```bash
cd activity-time-tracker
```

3. Install dependencies:

```bash
npm install
```

4. Start the development server:

```bash
npm run dev
```

5. Open [http://localhost:3000](http://localhost:3000) in your browser.

## 📊 Data Storage

DayFlow uses browser LocalStorage to save completed sessions, custom activities, the current timer, and journal entries.

- No account or login is required.
- Data remains available in the same browser after refreshing the page.
- Data is stored separately for each browser and device.
- Clearing browser storage may remove all saved records. Under **Data Management**, use **Export Backup** to download a complete copy. **Import Backup** lets you merge missing records or replace your data after confirmation.

## 🌐 Deployment

The application is deployed using [Vercel](https://get-dayflow.vercel.app/).

## 👩‍💻 Author

**Shatabdi Sarker**

- GitHub: [@shatabdiss](https://github.com/shatabdiss)
- LinkedIn: [Shatabdi Sarker](https://www.linkedin.com/in/shatabdi-sarker-s/)

---

⭐ If you find this project useful, consider giving the repository a star!
