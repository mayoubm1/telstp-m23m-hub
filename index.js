const express = require('express');
const router = express.Router();
const { OpenAI } = require('openai');
const { supabase } = require('./supabaseClient');

// Initialize AI Client for Mistral (uses the MISTRAL_API_KEY from environment variables)
const MISTRAL_API_KEY = process.env.MISTRAL_API_KEY;
const openai = new OpenAI({
    apiKey: MISTRAL_API_KEY,
});

// POST endpoint for M2-3M research analysis
router.post('/analyze', async (req, res) => {
    const { query, user_id } = req.body;

    if (!query) {
        return res.status(400).json({ success: false, message: 'Query is required.' });
    }

    try {
        // 1. Fetch relevant data from Supabase (e.g., publications, research_data)
        // This acts as the RAG context for the Mistral model
        const { data: publications, error: dbError } = await supabase
            .from('publications')
            .select('title, abstract')
            .limit(5);

        if (dbError) {
            console.error('Supabase Fetch Error:', dbError);
            throw new Error('Failed to fetch publications from Supabase.');
        }

        const contextData = publications.map(p => `Title: ${p.title}\nAbstract: ${p.abstract}`).join('\n---\n');

        // 2. Implement Mistral API call logic here
        const systemPrompt = `You are the M2-3M Research Assistant, an expert AI for the TELsTP Unified AI Platform. Your task is to perform a deep analysis on the user's query based *only* on the provided internal publications and data. Provide a concise, structured report that synthesizes the internal data with the user's request. Do not use external knowledge.`;
        const userPrompt = `Internal Publications for Context:\n\n${contextData}\n\nUser Query: "${query}"`;

        const completion = await openai.chat.completions.create({
            model: "gemini-2.5-flash", // Using a supported model for the Mistral-like task
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt }
            ],
            temperature: 0.2,
        });

        const analysisReport = completion.choices[0].message.content;

        const analysisResult = {
            summary: analysisReport,
            publications: publications,
            // ... other M2-3M specific fields
        };

        // 3. Save the analysis to a Supabase table (e.g., research_outputs)
        // Assuming a table named 'research_outputs' exists with a 'report' column
        const { error: insertError } = await supabase
            .from('research_outputs')
            .insert([{ user_id: user_id || 'anonymous', query: query, report: analysisReport }]);

        if (insertError) {
            console.error('Supabase Insert Error:', insertError);
            // Do not throw a critical error if insert fails, as the report is already generated
        }

        return res.json({ success: true, data: analysisResult });

    } catch (error) {
        console.error('M2-3M Analysis Error:', error.message);
        return res.status(500).json({ success: false, message: 'Internal server error during analysis: ' + error.message });
    }
});

// The protocol only specified the /analyze endpoint, so I will remove the /research endpoint
// and keep the router export.
module.exports = router;
