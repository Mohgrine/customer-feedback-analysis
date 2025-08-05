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
LOOKBACK_HOURS = 24  # Only get posts from last 24 hours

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

def get_new_posts(client, since_time):
    """Scrape new posts from the last 24 hours"""
    new_posts = []
    
    print(f"🔍 Checking for new posts since {since_time.strftime('%Y-%m-%d %H:%M')}")
    
    for page_url in FACEBOOK_PAGES:
        print(f"📌 Checking page: {page_url}")
        run = client.actor("apify/facebook-posts-scraper").call(
            run_input={
                "startUrls": [{"url": page_url, "method": "GET"}],
                "resultsLimit": 20,
                "lang": "en"
            }
        )
        
        for item in client.dataset(run["defaultDatasetId"]).iterate_items():
            # Convert timestamp to datetime
            post_time = dateutil.parser.parse(item["time"])
            
            # Only include posts from the last 24 hours
            if post_time > since_time:
                # Extract only the fields we need
                post_data = {
                    "id": item["postId"],
                    "url": item["url"].strip(),
                    "topLevelUrl": item["topLevelUrl"].strip(),
                    "text": item["text"],
                    "timestamp": item["timestamp"],
                    "datetime": post_time.isoformat(),
                    "likes": item["likes"],
                    "comments": item["comments"],
                    "shares": item["shares"] if item["shares"] is not None else 0
                }
                new_posts.append(post_data)
                print(f"   ✅ New post found: {post_time.strftime('%Y-%m-%d %H:%M')}")
        
        time.sleep(2)  # Rate limiting
    
    print(f"📦 Found {len(new_posts)} new posts")
    return new_posts

def get_new_comments(client, post_urls):
    """Scrape comments for new posts"""
    all_comments = []
    
    print(f"💬 Checking comments for {len(post_urls)} new posts...")
    
    for url in post_urls:
        print(f"   📝 Scraping comments for: {url}")
        run = client.actor("apify/facebook-comments-scraper").call(
            run_input={
                "startUrls": [{"url": url, "method": "GET"}],
                "resultsLimit": 50,
                "includeNestedComments": False
            }
        )
        
        for item in client.dataset(run["defaultDatasetId"]).iterate_items():
            # Extract only the fields we need
            comment_data = {
                "id": item["id"],
                "inputUrl": item["inputUrl"].strip(),
                "text": item["text"],
                "timestamp": item["date"],
                "likesCount": int(item["likesCount"]) if item["likesCount"].isdigit() else 0,
                "commentsCount": item["commentsCount"],
                "profileId": item["profileId"],
                "profileName": item["profileName"]
            }
            all_comments.append(comment_data)
        
        time.sleep(1)
    
    print(f"📥 Found {len(all_comments)} new comments")
    return all_comments

def process_new_data():
    """Process only new data since last run"""
    client = ApifyClient(os.getenv("APIFY_TOKEN"))
    data = load_existing_data()
    
    # If initial scrape not done, exit
    if not data["initial_scrape_complete"]:
        print("❌ Initial historical scrape not completed. Run initial_scrape.py first.")
        return
    
    # Calculate time window (last 24 hours)
    since_time = datetime.now() - timedelta(hours=LOOKBACK_HOURS)
    
    # Convert last_run to datetime if exists
    if data["last_run"]:
        last_run = datetime.fromisoformat(data["last_run"])
        # Use the more recent of the two time windows
        since_time = max(since_time, last_run)
    
    print(f"⏳ Processing data since: {since_time}")
    
    # 1. Get new posts
    new_posts = get_new_posts(client, since_time)
    
    # 2. Get comments for new posts
    new_comments = []
    if new_posts:
        post_urls = [post["url"] for post in new_posts]
        new_comments = get_new_comments(client, post_urls)
    
    # 3. Prepare for batch analysis
    print("🧠 Preparing data for batch analysis...")
    
    # Collect texts for new items only
    new_post_texts = []
    new_comment_texts = []
    new_post_indices = []  # To track which new post corresponds to which text
    new_comment_indices = []  # To track which new comment corresponds to which text
    
    # Filter out existing posts/comments
    existing_post_ids = {post["id"] for post in data["posts"]}
    existing_comment_ids = {comment["id"] for post in data["posts"] for comment in post["comments_data"]}
    
    # Process new posts
    for i, post in enumerate(new_posts):
        if post["id"] not in existing_post_ids:
            new_post_texts.append(post["text"] or "No text content")
            new_post_indices.append(i)
    
    # Process new comments
    for i, comment in enumerate(new_comments):
        if comment["id"] not in existing_comment_ids:
            new_comment_texts.append(comment["text"] or "No text content")
            new_comment_indices.append(i)
    
    print(f"🚀 Starting parallel analysis of {len(new_post_texts) + len(new_comment_texts)} new texts...")
    
    # 4. Process new texts in parallel batches
    new_post_results = []
    new_comment_results = []
    
    if new_post_texts:
        new_post_results = analyze_multiple_texts(new_post_texts)
    
    if new_comment_texts:
        new_comment_results = analyze_multiple_texts(new_comment_texts)
    
    # 5. Update data structure with new items
    new_post_count = 0
    new_comment_count = 0
    
    # Add new posts with their analysis results
    for idx, orig_idx in enumerate(new_post_indices):
        post = new_posts[orig_idx]
        result = new_post_results[idx]
        
        data["posts"].append({
            "id": post["id"],
            "url": post["url"],
            "topLevelUrl": post["topLevelUrl"],
            "text": post["text"],
            "timestamp": post["timestamp"],
            "datetime": post["datetime"],
            "likes": post["likes"],
            "comments": post["comments"],
            "shares": post["shares"],
            "sentiment": result["sentiment"],
            "problems": result["problems"],
            "comments_data": []
        })
        new_post_count += 1
    
    # Add new comments with their analysis results
    for idx, orig_idx in enumerate(new_comment_indices):
        comment = new_comments[orig_idx]
        result = new_comment_results[idx]
        
        # Find the corresponding post
        post_found = False
        for post in data["posts"]:
            if post["url"] == comment["inputUrl"]:
                post["comments_data"].append({
                    "id": comment["id"],
                    "text": comment["text"],
                    "timestamp": comment["timestamp"],
                    "likesCount": comment["likesCount"],
                    "commentsCount": comment["commentsCount"],
                    "profileId": comment["profileId"],
                    "profileName": comment["profileName"],
                    "sentiment": result["sentiment"],
                    "problems": result["problems"]
                })
                new_comment_count += 1
                post_found = True
                break
        
        if not post_found:
            logger.warning(f"⚠️ Could not find post for comment: {comment['id']}")
    
    # 6. Update last run time and save
    data["last_run"] = datetime.now().isoformat()
    save_data(data)
    
    print(f"✅ Incremental update complete!")
    print(f"   • {new_post_count} new posts processed")
    print(f"   • {new_comment_count} new comments processed")
    print(f"   • Total posts in database: {len(data['posts'])}")

def run_fetch():
    """Wrapper function for scheduler"""
    try:
        process_new_data()
    except Exception as e:
        print(f"❌ Data fetch failed: {str(e)}")
        import traceback
        traceback.print_exc()