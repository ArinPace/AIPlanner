// Classify locally; never relay raw provider errors, headers, or request bodies.
export function providerError(value) {
 const text=JSON.stringify(value||{}).toLowerCase()
 if(/usage_limit|quota|rate.limit|insufficient_quota/.test(text))return 'The AI account has reached its usage limit. Check your plan limits before retrying.'
 if(/unauthorized|authentication|token.*expired|refresh_token|401|403/.test(text))return 'The AI account authorization needs renewal. Reconnect AI in Agent Setup.'
 if(/model.*(?:not.found|not.supported|unavailable)|model_not_found/.test(text))return 'The selected AI model is unavailable for this account. Choose an available model in Agent Setup.'
 if(/timeout|timed.out|connection|dns|network|stream.*disconnect/.test(text))return 'The AI provider connection failed. Your saved messages are kept; try again after the connection recovers.'
 return 'The AI provider could not complete this run. Check account access and model availability.'
}
