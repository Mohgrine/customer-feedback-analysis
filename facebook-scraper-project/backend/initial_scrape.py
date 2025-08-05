import os
import json
import time
from datetime import datetime, timedelta
from apify_client import ApifyClient
from dotenv import load_dotenv
from agent.process_data import analyze_multiple_texts
import dateutil.parser

load_dotenv()

DATA_FILE = "backend/data.json"
FACEBOOK_PAGES = [url.strip() for url in os.getenv("FACEBOOK_PAGES", "").split(",")]
HISTORICAL_START_DATE = datetime.strptime(os.getenv("HISTORICAL_START_DATE", "2023-08-01"), "%Y-%m-%d")

def load_existing_data():
    """Load existing data or initialize new structure"""
    if os.path.exists(DATA_FILE):
        with open(DATA_FILE, 'r') as f:
            return json.load(f)
    return {
        "initial_scrape_complete": False,
        "last_run": None,
        "posts": []
    }

def save_data(data):
    """Save processed data to JSON"""
    with open(DATA_FILE, 'w') as f:
        json.dump(data, f, indent=2)

def clean_url(url):
    """Remove extra spaces and normalize URLs"""
    return url.strip() if url else ""

def get_historical_posts(client):
    """Scrape posts from HISTORICAL_START_DATE to present"""
    all_posts = []
    print(f"🔍 Starting historical scrape from {HISTORICAL_START_DATE.strftime('%Y-%m-%d')} to present...")
    
    for page_url in FACEBOOK_PAGES:
        print(f"📌 Processing page: {page_url}")
        run = client.actor("apify/facebook-posts-scraper").call(
            run_input={
                "startUrls": [{"url": page_url, "method": "GET"}],
                "resultsLimit": 0,
                "lang": "en"
            }
        )
        
        for item in client.dataset(run["defaultDatasetId"]).iterate_items():
            # Convert timestamp to datetime
            post_time = dateutil.parser.parse(item["time"])
            
            # Only include posts from HISTORICAL_START_DATE onward
            if post_time >= HISTORICAL_START_DATE:
                # Extract only the fields we need
                post_data = {
                    "id": item["postId"],
                    "url": clean_url(item["url"]),
                    "topLevelUrl": clean_url(item["topLevelUrl"]),
                    "text": item["text"],
                    "timestamp": item["timestamp"],
                    "datetime": post_time.isoformat(),
                    "likes": item["likes"],
                    "comments": item["comments"],
                    "shares": item["shares"] if item["shares"] is not None else 0
                }
                all_posts.append(post_data)
                print(f"   ✅ Found post from {post_time.strftime('%Y-%m-%d')}")
        
        time.sleep(3)  # Be gentle with rate limiting
    
    print(f"📦 Total historical posts found: {len(all_posts)}")
    return all_posts

def get_post_comments(client, post_urls):
    """Scrape comments for historical posts"""
    all_comments = []
    total_posts = len(post_urls)
    
    print(f"💬 Starting comment scraping for {total_posts} posts...")
    
    for i, url in enumerate(post_urls):
        print(f"   📝 ({i+1}/{total_posts}) Scraping comments for: {url}")
        
        run = client.actor("apify/facebook-comments-scraper").call(
            run_input={
                "startUrls": [{"url": url, "method": "GET"}],
                "resultsLimit": 100,
                "includeNestedComments": False
            }
        )
        
        for item in client.dataset(run["defaultDatasetId"]).iterate_items():
            # Extract only the fields we need
            comment_data = {
                "id": item["id"],
                "inputUrl": clean_url(item["inputUrl"]),
                "text": item["text"],
                "timestamp": item["date"],
                "likesCount": int(item["likesCount"]) if item["likesCount"].isdigit() else 0,
                "commentsCount": item["commentsCount"],
                "profileId": item["profileId"],
                "profileName": item["profileName"]
            }
            all_comments.append(comment_data)
        
        time.sleep(1.5)  # Gentle rate limiting
    
    print(f"📥 Total historical comments collected: {len(all_comments)}")
    return all_comments

def process_historical_data():
    """Perform the one-time historical data collection"""
    client = ApifyClient(os.getenv("APIFY_TOKEN"))
    data = load_existing_data()
    
    # 1. Get historical posts
    all_posts = get_historical_posts(client)
    
    # 2. Get comments for those posts
    post_urls = [post["url"] for post in all_posts]
    all_comments = get_post_comments(client, post_urls)
    
    # 3. Prepare for batch analysis
    print("🧠 Preparing data for batch analysis...")
    
    # Collect all texts for batch processing
    post_texts = [post["text"] or "No text content" for post in all_posts]
    comment_texts = [comment["text"] or "No text content" for comment in all_comments]
    
    # 4. Process all texts in parallel batches
    print(f"🚀 Starting parallel analysis of {len(post_texts) + len(comment_texts)} texts...")
    
    # Analyze posts
    post_results = analyze_multiple_texts(post_texts)
    
    # Analyze comments
    comment_results = analyze_multiple_texts(comment_texts)
    
    # 5. Build processed data structure
    processed_posts = []
    
    # Process posts with their analysis results
    for i, post in enumerate(all_posts):
        post.update({
            "sentiment": post_results[i]["sentiment"],
            "problems": post_results[i]["problems"]
        })
        
        # Find comments for this post
        post_comments = []
        for j, comment in enumerate(all_comments):
            if comment["inputUrl"] == post["url"]:
                comment.update({
                    "sentiment": comment_results[j]["sentiment"],
                    "problems": comment_results[j]["problems"]
                })
                post_comments.append(comment)
        
        processed_posts.append({
            "id": post["id"],
            "url": post["url"],
            "topLevelUrl": post["topLevelUrl"],
            "text": post["text"],
            "timestamp": post["timestamp"],
            "datetime": post["datetime"],
            "likes": post["likes"],
            "comments": post["comments"],
            "shares": post["shares"],
            "sentiment": post["sentiment"],
            "problems": post["problems"],
            "comments_data": post_comments
        })
    
    # 6. Update data structure
    data["initial_scrape_complete"] = True
    data["last_run"] = datetime.now().isoformat()
    data["posts"] = processed_posts
    
    # 7. Save historical data
    save_data(data)
    print(f"✅ Historical data processing complete! Saved {len(processed_posts)} posts with comments")

if __name__ == "__main__":
    process_historical_data()
    print("🎉 Initial historical scrape finished successfully!")