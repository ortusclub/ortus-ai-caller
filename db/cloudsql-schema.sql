--
-- PostgreSQL database dump
--

\restrict 5hBtQoOukjXRAZsgfI2y6gz0AkhkgQ7xQOarU602H0ZOB4KGPNYFviEU2ISADAN

-- Dumped from database version 18.6 (6569466)
-- Dumped by pg_dump version 18.6 (Debian 18.6-1.pgdg13+2)

SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

-- CREATE SCHEMA public; (public already exists)


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: campaigns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.campaigns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    event_name text NOT NULL,
    event_venue text DEFAULT ''::text NOT NULL,
    event_city text DEFAULT ''::text NOT NULL,
    event_date date NOT NULL,
    event_format text DEFAULT ''::text NOT NULL,
    gd_name text NOT NULL,
    gd_email text NOT NULL,
    target_audience text DEFAULT ''::text NOT NULL,
    event_context text DEFAULT ''::text NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    status_note text DEFAULT ''::text NOT NULL,
    round integer DEFAULT 0 NOT NULL,
    assistant_id text,
    assistant_name text,
    timezone text,
    concurrency integer DEFAULT 1 NOT NULL,
    sms_enabled boolean DEFAULT true NOT NULL,
    sms_template text DEFAULT ''::text NOT NULL,
    calls_this_run integer DEFAULT 0 NOT NULL,
    started_at timestamp with time zone,
    started_by text,
    dispatch_lock timestamp with time zone,
    gd_pronouns text DEFAULT 'They/Them'::text NOT NULL,
    event_time text DEFAULT ''::text NOT NULL,
    event_timezone text DEFAULT ''::text NOT NULL,
    expected_guests text DEFAULT ''::text NOT NULL,
    client_name text DEFAULT ''::text NOT NULL,
    call_mode text DEFAULT 'ai'::text NOT NULL,
    sms_from_number text DEFAULT ''::text NOT NULL
);


--
-- Name: kv; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kv (
    key text NOT NULL,
    value text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: leads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    campaign_id uuid NOT NULL,
    "position" integer NOT NULL,
    first_name text DEFAULT ''::text NOT NULL,
    phone text NOT NULL,
    email text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'Pending'::text NOT NULL,
    status_detail text DEFAULT ''::text NOT NULL,
    call_id text,
    call_attempt integer DEFAULT 0 NOT NULL,
    voicemail_left_count integer DEFAULT 0 NOT NULL,
    started_at timestamp with time zone,
    ended_at timestamp with time zone,
    ended_reason text,
    summary text DEFAULT ''::text NOT NULL,
    transcript text DEFAULT ''::text NOT NULL,
    recording_url text DEFAULT ''::text NOT NULL,
    cost numeric(10,4) DEFAULT 0 NOT NULL,
    lead_quality text DEFAULT ''::text NOT NULL,
    corrected_email text DEFAULT ''::text NOT NULL,
    callback_when text DEFAULT ''::text NOT NULL,
    sms_status text DEFAULT ''::text NOT NULL,
    sms_body text DEFAULT ''::text NOT NULL,
    sms_sent_at timestamp with time zone,
    last_reply text DEFAULT ''::text NOT NULL,
    last_reply_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    record_id text DEFAULT ''::text NOT NULL,
    email_verification text DEFAULT ''::text NOT NULL,
    reply_closed_at timestamp with time zone
);


--
-- Name: sms_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sms_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    twilio_sid text,
    direction text NOT NULL,
    phone text NOT NULL,
    body text NOT NULL,
    lead_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_by text DEFAULT ''::text NOT NULL,
    status text DEFAULT ''::text NOT NULL,
    from_number text DEFAULT ''::text NOT NULL
);


--
-- Name: campaigns campaigns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaigns
    ADD CONSTRAINT campaigns_pkey PRIMARY KEY (id);


--
-- Name: kv kv_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kv
    ADD CONSTRAINT kv_pkey PRIMARY KEY (key);


--
-- Name: leads leads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leads
    ADD CONSTRAINT leads_pkey PRIMARY KEY (id);


--
-- Name: sms_messages sms_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sms_messages
    ADD CONSTRAINT sms_messages_pkey PRIMARY KEY (id);


--
-- Name: sms_messages sms_messages_twilio_sid_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sms_messages
    ADD CONSTRAINT sms_messages_twilio_sid_key UNIQUE (twilio_sid);


--
-- Name: leads_call_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX leads_call_id_idx ON public.leads USING btree (call_id) WHERE (call_id IS NOT NULL);


--
-- Name: leads_campaign_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX leads_campaign_idx ON public.leads USING btree (campaign_id, "position");


--
-- Name: leads_phone_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX leads_phone_idx ON public.leads USING btree (phone);


--
-- Name: leads_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX leads_status_idx ON public.leads USING btree (campaign_id, status);


--
-- Name: sms_lead_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sms_lead_idx ON public.sms_messages USING btree (lead_id, created_at);


--
-- Name: sms_phone_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sms_phone_idx ON public.sms_messages USING btree (phone, created_at DESC);


--
-- Name: leads leads_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leads
    ADD CONSTRAINT leads_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.campaigns(id) ON DELETE CASCADE;


--
-- Name: sms_messages sms_messages_lead_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sms_messages
    ADD CONSTRAINT sms_messages_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES public.leads(id) ON DELETE SET NULL;


--
-- PostgreSQL database dump complete
--

\unrestrict 5hBtQoOukjXRAZsgfI2y6gz0AkhkgQ7xQOarU602H0ZOB4KGPNYFviEU2ISADAN

