# Alt Life Labs Kanban Board

A Docker-ready Kanban board built with React, Express, and file-based persistence. It is designed to be easy to demo in an interview, validate quickly, and tweak live if needed.

## Features
- Create, edit, delete, and move tasks across `Todo`, `In Progress`, and `Done`
- Search and filter by status or priority
- Authenticated workflow with login and in-app registration
- Task comments and activity log timeline
- Due date reminder feed for due-soon and overdue tasks
- Analytics dashboard with completion KPIs and status distribution bars
- Docker Compose setup for frontend and backend containers
- Persistent JSON storage mounted through a Docker volume

## Demo Credentials
- Username: `admin`
- Password: `admin123`

## Run with Docker
1. Build and start the containers:

```bash
docker compose up --build
```

2. Open the app at:
- Frontend: `http://localhost:8080`
- API health check: `http://localhost:3001/api/health`

## Local Development
Backend:

```bash
cd backend
npm install
npm run dev
```

Frontend:

```bash
cd frontend
npm install
npm run dev
```

The frontend runs on Vite and proxies API calls to the backend during development.

## Auth Notes
- Authentication uses bearer tokens from `/api/auth/login` or `/api/auth/register`.
- Protected endpoints include `/api/board`, `/api/tasks/*`, `/api/analytics`, and `/api/reminders`.

## Validation
See `docs/validation-report.md` for the validation template.

## Submission Checklist
- Share the repository link.
- Include a completed validation document with screenshots.
- Add any screen recording or extra artifact if you used one.
- Confirm the Docker instructions were tested on your machine.
- State clearly which parts of the project were AI-assisted, if any.

## AI Assistance Disclosure
This project was created with AI assistance for scaffolding and implementation support. Replace this note with your final disclosure if you need to describe a different level of AI use.
