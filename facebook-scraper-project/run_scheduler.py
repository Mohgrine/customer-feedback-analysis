import os
import json
from datetime import datetime
from backend.fetch_data import run_fetch
from backend.initial_scrape import process_historical_data

DATA_FILE = "backend/data.json"

def check_initial_scrape():
    """Check if initial historical scrape has been completed"""
    if not os.path.exists(DATA_FILE):
        print("📁 No data file found. Running initial historical scrape...")
        process_historical_data()
        return
    
    with open(DATA_FILE, 'r') as f:
        data = json.load(f)
        if not data.get("initial_scrape_complete", False):
            print("🔄 Initial historical scrape not completed. Running now...")
            process_historical_data()

def run_daily_update():
    print(f"[{datetime.now()}] 🕒 Starting daily data fetch")
    run_fetch()
    print(f"[{datetime.now()}] ✅ Data fetch completed")

if __name__ == "__main__":
    print("🚀 Facebook Scraper System Starting Up...")
    
    # First, ensure historical data is collected
    check_initial_scrape()
    
    # Then run the daily update immediately
    run_daily_update()
    
    print("✅ Initial run completed. System ready.")
    print("💡 To schedule daily updates, set up a GitHub Action or cron job to run this script daily.")