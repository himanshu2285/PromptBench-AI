.PHONY: up down dev-api dev-ui test bench

up:            ## Build and start Postgres, API and UI
	docker compose up --build

down:
	docker compose down

dev-api:       ## Run the API locally on SQLite (http://localhost:8000/docs)
	cd backend && uvicorn app.main:app --reload --port 8000

dev-ui:        ## Run the UI locally (http://localhost:3000)
	cd frontend && npm install && npm run dev

test:
	cd backend && python -m pytest -q

bench:         ## Offline benchmark from the command line
	cd backend && python -m scripts.benchmark --dataset app/seed/nimbus_docs_qa.json --prompt "Docs QA" \
		--models simulator:sim-large simulator:sim-small
