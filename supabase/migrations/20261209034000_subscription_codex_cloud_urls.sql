alter table public.planner_subscription_chats drop constraint planner_subscription_chats_provider_url_check;
alter table public.planner_subscription_chats add constraint planner_subscription_chats_provider_url_check check (provider_url is null or provider_url ~ '^https://chatgpt[.]com/((g/[A-Za-z0-9_-]+/)?c/[A-Za-z0-9_-]+|local/[A-Fa-f0-9-]{36})$');
