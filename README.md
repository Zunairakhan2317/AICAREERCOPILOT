# AI Career Co-Pilot

A full-stack application that helps job seekers optimize their resumes for ATS compatibility, match against job descriptions, and prepare for interviews.

## Overview

The AI Career Co-Pilot provides an end-to-end workflow for:

- **Resume Upload & Parsing** — Upload PDF resumes; automatically extract text using PyMuPDF (fallback pdfplumber)
- **ATS Tailoring** — Rewrite experience bullets to align with target job descriptions; generate polished .docx files
- **Job Matching** — Compare resumes against job descriptions and receive match scores, matching/missing skills, and tailored suggestions
- **Job Tracking** — Discover public tech jobs and manage applications in a searchable board or list
- **Interview Preparation** — Start mock interview sessions with structured questions and scorecards
- **Roadmap Planning** — Plan your career progression with guided milestones

## Architecture

| Layer | Technology |
|---|---|
| **Frontend** | Next.js 16, React 19, Tailwind CSS v4 |
| **Backend** | FastAPI, Supabase (PostgreSQL), JWT auth |
| **LLM** | Google GenAI (Gemini) + Groq (Llama) |
| **PDF Parsing** | PyMuPDF, pdfplumber |
| **Doc Generation** | python-docx |

## Quick Start

### Prerequisites

- Python 3.12+
- Node.js 20+
- Supabase project

### Backend

```bash
cd apps/api
python -m venv venv
.\venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env  # fill in SUPABASE_URL, SUPABASE_KEY, JWT_SECRET_KEY
uvicorn main:app --reload
```

API will be available at `http://localhost:8000`

### Frontend

```bash
cd apps/web
npm install
cp .env.example .env  # fill in NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY
npm run dev
```

Web app will be available at `http://localhost:3000`

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/` | Root health check |
| `GET` | `/health` | Backend health status |
| `GET` | `/v1/models` | List available LLM models |
| `POST` | `/api/auth/signup` | Register new user |
| `POST` | `/api/auth/login` | Authenticate user |
| `POST` | `/api/resume/upload` | Upload and parse resume PDF |
| `GET` | `/api/resume/{user_id}` | List user's resumes |
| `POST` | `/api/resume/tailor` | Tailor resume for a job description |
| `POST` | `/api/job-match/` | Calculate job-resume match score |
| `GET` | `/api/jobs/discover` | Search public jobs by keyword, location, and remote status |
| `GET` | `/api/jobs/{user_id}` | List a user's tracked applications |
| `POST` | `/api/jobs` | Add a manual application or track a discovered job |
| `PATCH` | `/api/jobs/{job_id}` | Update a tracked application |
| `DELETE` | `/api/jobs/{job_id}` | Remove a tracked application (`user_id` query parameter required) |
| `GET` | `/api/roadmap/{user_id}` | View career roadmap |
| `POST` | `/api/interview/start` | Start mock interview |

See `apps/api/schemas.py` and `apps/api/routers/` for full request/response models.

## Features

### Resume Pipeline
- PDF text extraction (PyMuPDF first, pdfplumber fallback)
- Structured data parsing (contact info, experience, education, skills)
- Validation against Pydantic schemas
- Supabase storage with user scoping

### ATS Tailoring
- LLM-powered bullet rewriting for job alignment
- Keyword extraction from job descriptions
- Professional summary generation
- .docx export with formatted layout
- Cover letter generation

### Job Matching
- AI-generated match scores (0-100)
- Matching/missing skill identification
- Strengths and gaps analysis
- Tailored summary and suggestions
- Persisted analysis history

### Job Tracking
- Discover public tech jobs from Arbeitnow; search by keyword or location and filter for remote roles
- Save discovered jobs or add applications manually
- Track applications across Saved, Applied, Interview, Offer, and Rejected statuses
- View applications as a board or list, with search and status filtering
- Store job links, location, salary range, applied and follow-up dates, notes, job descriptions, match scores, and linked resumes
- Edit or delete tracked applications

### Authentication
- Email/password signup/login
- bcrypt password hashing
- JWT tokens (24-hour sessions)
- Supabase user management

## Project Structure

```
ai-career-copilot/
├── README.md              # This file — comprehensive overview
├── apps/
│   ├── api/               # FastAPI backend
│   │   ├── main.py        # App entry, routers, health endpoints
│   │   ├── schemas.py     # Pydantic models
│   │   ├── database.py    # Supabase client
│   │   ├── routers/       # API route handlers
│   │   └── services/      # Business logic (ATS, PDF, Job matching)
│   └── web/               # Next.js frontend
│       ├── app/           # App Router pages & layouts
│       ├── components/    # UI components (shadcn-based)
│       ├── lib/           # Utilities (auth context, etc.)
│       └── package.json   # Dependencies
└── memory/                # Agent memory state
```

## Development

### Adding a New API Route

1. Define Pydantic schema in `apps/api/schemas.py`
2. Add route handler in `apps/api/routers/` (e.g., `routers/new_route.py`)
3. Include router in `apps/api/main.py`
4. Add UI page in `apps/web/app/`

### Adding a New LLM Feature

1. Create prompt in the relevant `services/*.py` file
2. Use `llm_client.call_llm(prompt, provider="auto")` to invoke the model
3. Parse JSON response with fence-stripper utility `_strip_json_fences()`
4. Validate required fields before returning

## Environment Variables

### Backend (.env)

```
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key_here
GEMINI_API_KEY=your_gemini_api_key_here
GROQ_API_KEY=your_groq_api_key_here
```

### Frontend (.env)

```
NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
```

## License

MIT