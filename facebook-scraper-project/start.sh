#!/bin/sh

# Create data directory if it doesn't exist
mkdir -p backend

# Initialize data.json if it doesn't exist
if [ ! -f "backend/data.json" ]; then
    echo "{
        \"initial_scrape_complete\": false,
        \"last_run\": null,
        \"posts\": []
    }" > backend/data.json
    echo "✅ Initialized data.json"
fi

# Start the web server in the background
echo "🌐 Starting web server on port $PORT..."
python -m http.server $PORT &
SERVER_PID=$!

# Run the initial scrape if needed
if [ ! -f "initial_scrape_completed" ]; then
    echo "🔄 Running initial historical scrape..."
    python backend/initial_scrape.py
    touch initial_scrape_completed
    echo "✅ Initial scrape completed"
    
    # Update last_run timestamp
    CURRENT_TIME=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
    jq --arg time "$CURRENT_TIME" '.last_run = $time' backend/data.json > tmp.json && mv tmp.json backend/data.json
fi

# Start the scheduler
echo "⏰ Starting scheduler for daily updates..."
python run_scheduler.py &

# Keep the container running
echo "✅ All services started successfully"
wait $SERVER_PID