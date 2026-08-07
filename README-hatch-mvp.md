# Hatch Local Dev Environment MVP

This repository contains a **Minimal Viable Product (MVP)** for the Hatch coding platform.  
The goal is to provide students with a **local sandboxed development environment** that runs on their own machine, with VSCode integration, assignment management, and telemetry capture for instructor analytics.

## Features (MVP)

- Cross-platform local development environment (Windows, Mac, Linux)
- Containerized student workspace using Docker
- VSCode Dev Container integration
- CLI tool for fetching assignments, launching VSCode, and running tests
- Telemetry capture (edits, terminal commands, test runs)
- Instructor backend for auth and telemetry storage

## Prerequisites

Students need to install:

- Docker Desktop / Docker Engine
- VSCode
- Node.js 18+
- Git (optional)

## Repository Structure

```text
hatch-mvp/
├─ cli/
├─ assignments/
├─ devcontainer/
│   ├─ Dockerfile
│   └─ devcontainer.json
├─ telemetry/
├─ backend/
└─ README.md
```

## CLI Tool Overview

The CLI tool `hatch-code` handles:

1. Authentication
2. Fetching assignments
3. Launching VSCode inside a container
4. Running tests and telemetry capture
5. Submission

### CLI Commands

```bash
npm install -g ./cli
hatch-code login
hatch-code list
hatch-code clone assignment1
hatch-code open assignment1
hatch-code test assignment1
hatch-code submit assignment1
```

## DevContainer Setup

### devcontainer.json

```json
{
  "name": "Hatch MVP",
  "dockerFile": "Dockerfile",
  "workspaceFolder": "/workspace",
  "extensions": [
    "ms-vscode.cpptools",
    "ms-python.python",
    "esbenp.prettier-vscode"
  ],
  "postCreateCommand": "npm install"
}
```

### Dockerfile

```dockerfile
FROM mcr.microsoft.com/vscode/devcontainers/base:ubuntu

RUN apt-get update && \
    apt-get install -y git curl python3 python3-pip build-essential

RUN curl -fsSL https://deb.nodesource.com/setup_18.x | bash - && \
    apt-get install -y nodejs

WORKDIR /workspace
```

## Telemetry Module

Capture:

- File edits
- Terminal commands
- Test results
- Time spent per file

Send asynchronously:

```json
POST /api/telemetry
{
  "userId": "...",
  "assignmentId": "...",
  "events": []
}
```

## Backend MVP

Node.js + Express

Endpoints:

```text
POST /api/auth/login
GET  /api/assignments
POST /api/telemetry
POST /api/submissions
```

Persist to SQLite for MVP simplicity.

## Student Workflow

1. Install prerequisites
2. `hatch-code login`
3. `hatch-code clone assignment1`
4. `hatch-code open assignment1`
5. Edit and test
6. `hatch-code submit assignment1`

## Developer Notes

- Use VSCode Dev Containers
- Use Docker volumes
- Telemetry is the differentiator
- Keep backend minimal

## Future Enhancements

- Automated grading
- Replay
- Analytics dashboard
- Hint engine
- One-click installer
