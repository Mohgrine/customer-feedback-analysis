import concurrent.futures
from langchain_openai import ChatOpenAI
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import JsonOutputParser
from langchain_core.pydantic_v1 import BaseModel, Field
import os
from dotenv import load_dotenv
import logging
import time
from typing import List, Dict, Any, Optional

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger('analysis')

load_dotenv()

class AnalysisResult(BaseModel):
    sentiment: str = Field(description="positive, negative, or neutral")
    problems: list = Field(description="list of detected problems")

def analyze_batch(texts: List[str]) -> List[Dict[str, Any]]:
    """
    Analyze a batch of texts using DeepSeek API
    
    Args:
        texts: List of texts to analyze
        
    Returns:
        List of analysis results in the same order as input texts
    """
    if not texts:
        return []
    
    # Create parser and prompt template
    parser = JsonOutputParser(pydantic_object=AnalysisResult)
    
    prompt = ChatPromptTemplate.from_messages([
        ("system", """You are a customer feedback analyst for Algerian telecom companies. Analyze the text and:
        1. Determine sentiment (positive/negative/neutral)
        2. Identify specific problems mentioned (e.g., network, billing, customer service)
        3. Output ONLY valid JSON with keys: 'sentiment', 'problems'
        
        Telecom-specific guidelines:
        - Focus on problems relevant to telecom: network, coverage, billing, customer service, pricing, internet speed
        - If text mentions "Ooredoo", "Djezzy", or "Mobilis", analyze accordingly
        - Common problem categories: network, coverage, billing, customer service, pricing, internet speed, outages
        
        Example output:
        {{"sentiment": "negative", "problems": ["network", "billing"]}}"""),
        ("user", "{input}")
    ])
    
    try:
        model = ChatOpenAI(
            base_url="https://api.deepseek.com/v1",
            api_key=os.getenv("DEEPSEEK_API_KEY"),
            model="deepseek-chat",
            temperature=0.2,
            max_retries=2
        )
        
        # Create a chain for the batch
        chain = prompt | model | parser
        
        # Process all texts in the batch
        results = []
        for text in texts:
            # Handle empty text
            if not text or len(text.strip()) == 0:
                results.append({"sentiment": "neutral", "problems": []})
                continue
                
            # Truncate long texts
            max_length = 1500
            if len(text) > max_length:
                text = text[:max_length] + " [truncated]"
                
            try:
                result = chain.invoke({"input": text})
                
                # Validate output
                if result["sentiment"] not in ["positive", "negative", "neutral"]:
                    result["sentiment"] = "neutral"
                
                # Normalize problem categories
                telecom_problems = ["network", "coverage", "billing", "customer service", 
                                   "pricing", "internet speed", "outages"]
                normalized_problems = []
                
                for problem in result["problems"]:
                    problem_lower = problem.lower()
                    for tp in telecom_problems:
                        if tp in problem_lower:
                            normalized_problems.append(tp)
                            break
                
                result["problems"] = list(set(normalized_problems))
                results.append(result)
            except Exception as e:
                logger.error(f"Analysis failed for text: '{text[:100]}...'", exc_info=True)
                results.append({"sentiment": "neutral", "problems": []})
                
        return results
        
    except Exception as e:
        logger.error(f"Batch analysis failed: {str(e)}", exc_info=True)
        # Return neutral results for all texts in the batch
        return [{"sentiment": "neutral", "problems": []} for _ in texts]

def analyze_texts_parallel(
    texts: List[str], 
    batch_size: int = 40, 
    max_workers: int = 50,
    retry_delay: float = 1.0
) -> List[Dict[str, Any]]:
    """
    Analyze multiple texts in parallel using batching
    
    Args:
        texts: List of texts to analyze
        batch_size: Number of texts to process in each batch
        max_workers: Maximum number of parallel workers
        retry_delay: Delay between retries in seconds
        
    Returns:
        List of analysis results in the same order as input texts
    """
    if not texts:
        return []
    
    # Split texts into batches
    batches = [texts[i:i + batch_size] for i in range(0, len(texts), batch_size)]
    logger.info(f"🧠 Processing {len(texts)} texts in {len(batches)} batches of size {batch_size}")
    
    # Process batches in parallel
    results = [None] * len(texts)
    failed_indices = []
    
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as executor:
        # Submit all batches for processing
        future_to_batch = {
            executor.submit(analyze_batch, batch): (batch_idx, start_idx) 
            for batch_idx, (start_idx, batch) in enumerate(zip(range(0, len(texts), batch_size), batches))
        }
        
        # Process results as they complete
        for future in concurrent.futures.as_completed(future_to_batch):
            batch_idx, start_idx = future_to_batch[future]
            try:
                batch_results = future.result()
                # Insert results at the correct position
                for i, result in enumerate(batch_results):
                    results[start_idx + i] = result
            except Exception as e:
                logger.error(f"❌ Batch {batch_idx} processing failed", exc_info=True)
                # Track failed indices for retry
                end_idx = min(start_idx + batch_size, len(texts))
                failed_indices.extend(range(start_idx, end_idx))
    
    # Retry failed analyses individually
    if failed_indices:
        logger.warning(f"⚠️ {len(failed_indices)} texts failed in batch processing. Retrying individually...")
        for idx in failed_indices:
            try:
                time.sleep(retry_delay)  # Avoid rate limiting
                results[idx] = analyze_text(texts[idx])
            except Exception as e:
                logger.error(f"❌ Final failure for text at index {idx}: {str(e)}")
                results[idx] = {"sentiment": "neutral", "problems": []}
    
    # Fill any remaining None values
    for i in range(len(results)):
        if results[i] is None:
            results[i] = {"sentiment": "neutral", "problems": []}
            
    return results

def analyze_text(text: str) -> dict:
    """
    Analyze single text (wrapper for parallel processing)
    
    Args:
        text: The text to analyze
        
    Returns:
        Dictionary with sentiment and problems
    """
    try:
        # For single texts, still apply our text cleaning
        if not text or len(text.strip()) == 0:
            return {"sentiment": "neutral", "problems": []}
            
        max_length = 1500
        if len(text) > max_length:
            text = text[:max_length] + " [truncated]"
            
        # Use the batch function but with a single item
        result = analyze_batch([text])[0]
        return result
    except Exception as e:
        logger.error(f"❌ Single text analysis failed: {str(e)}")
        return {"sentiment": "neutral", "problems": []}

def analyze_multiple_texts(texts: List[str]) -> List[dict]:
    """
    Analyze multiple texts efficiently using batching and parallelism
    
    Args:
        texts: List of texts to analyze
        
    Returns:
        List of analysis results
    """
    return analyze_texts_parallel(texts)