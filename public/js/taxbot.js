class TaxBot {
    constructor() {
        this.chatContainer = document.getElementById('chat-container');
        this.userInput = document.getElementById('user-input');
        this.sendBtn = document.getElementById('send-btn');
        
        this.init();
    }
    
    init() {
        this.sendBtn.addEventListener('click', () => this.sendMessage());
        this.userInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.sendMessage();
        });
        
        this.addBotMessage("Hello! I'm TaxBot. How can I help you with your tax filing today? You can ask me about deductions, tax regimes, Form-16, or anything else related to income tax!");
    }
    
    async sendMessage() {
        const message = this.userInput.value.trim();
        if (!message) return;
        
        this.addUserMessage(message);
        this.userInput.value = '';
        
        // Simulate bot thinking
        this.addBotMessage("Thinking...", true);
        
        const response = await this.getBotResponse(message);
        
        // Remove "Thinking..." message
        const thinkingMsg = this.chatContainer.lastChild;
        if (thinkingMsg.textContent === "Thinking...") {
            this.chatContainer.removeChild(thinkingMsg);
        }
        
        this.addBotMessage(response);
    }
    
    addUserMessage(message) {
        const messageDiv = document.createElement('div');
        messageDiv.className = 'message user-message';
        messageDiv.textContent = message;
        this.chatContainer.appendChild(messageDiv);
        this.scrollToBottom();
    }
    
    addBotMessage(message, isThinking = false) {
        const messageDiv = document.createElement('div');
        messageDiv.className = 'message bot-message';

        // Support object responses: { text, full, source, url }
        if (typeof message === 'object' && message !== null) {
            const { text, full, source, url } = message;
            const answerP = document.createElement('p');
            answerP.style.margin = '0 0 0.5rem 0';
            // Escape and render short answer (first-line)
            answerP.textContent = text;
            messageDiv.appendChild(answerP);

            if (full && full !== text) {
                const more = document.createElement('details');
                const summary = document.createElement('summary');
                summary.textContent = 'More details';
                more.appendChild(summary);
                const fullP = document.createElement('div');
                // preserve line breaks
                fullP.innerHTML = full.replace(/\n/g, '<br>');
                fullP.style.marginTop = '0.5rem';
                more.appendChild(fullP);
                messageDiv.appendChild(more);
            }

            if (source || url) {
                const footer = document.createElement('div');
                footer.style.marginTop = '0.6rem';
                footer.style.fontSize = '0.85rem';
                footer.style.opacity = '0.9';
                footer.style.display = 'flex';
                footer.style.gap = '0.6rem';
                footer.style.alignItems = 'center';

                if (source) {
                    const badge = document.createElement('span');
                    badge.textContent = source.toUpperCase();
                    badge.style.background = '#eef2ff';
                    badge.style.color = '#1e3a8a';
                    badge.style.padding = '0.15rem 0.5rem';
                    badge.style.borderRadius = '0.4rem';
                    badge.style.fontWeight = '700';
                    footer.appendChild(badge);
                }
                if (url) {
                    const link = document.createElement('a');
                    link.href = url;
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                    link.textContent = 'Read source';
                    link.style.color = '#2563eb';
                    footer.appendChild(link);
                }
                messageDiv.appendChild(footer);
            }
        } else {
            messageDiv.textContent = message;
            if (isThinking) {
                messageDiv.style.fontStyle = 'italic';
                messageDiv.style.color = '#6b7280';
            }
        }

        this.chatContainer.appendChild(messageDiv);
        this.scrollToBottom();
    }
    
    scrollToBottom() {
        this.chatContainer.scrollTop = this.chatContainer.scrollHeight;
    }
    
    async getBotResponse(message) {
        // Simple rule-based responses
        const responses = {
            'hello': 'Hi there! How can I assist you with your taxes today?',
            'hi': 'Hello! I\'m here to help with your tax questions. What would you like to know?',
            '80c': 'Section 80C allows deductions up to ₹1.5 lakh for various investments and expenses like:\n• EPF/PPF\n• ELSS Mutual Funds\n• Life Insurance Premiums\n• Home Loan Principal Repayment\n• NSC\n• 5-year Tax Saver FDs\n• Children\'s Tuition Fees',
            'hra': 'HRA (House Rent Allowance) exemption depends on:\n1. Actual HRA received\n2. 50% of basic salary (metro) or 40% (non-metro)\n3. Actual rent paid minus 10% of basic salary\nYou need rent receipts and landlord PAN if rent exceeds ₹1 lakh annually.',
            'regime': 'The New Tax Regime has lower rates but fewer deductions, while the Old Regime allows more deductions but has higher rates. Generally:\n• Choose New Regime if your deductions are less than ₹3.75 lakh\n• Choose Old Regime if you have substantial deductions\nI can help you compare if you provide your income details!',
            'form16': 'Form-16 is a TDS certificate from your employer containing:\n• Salary breakdown\n• TDS deducted\n• Other income details\n• Deductions claimed\nYou can upload it in Step 2 of our filing process for automatic data extraction.',
            'deduction': 'Common deductions include:\n• 80C: ₹1.5 lakh (investments)\n• 80D: ₹25,000-₹1 lakh (health insurance)\n• 80E: Education loan interest\n• HRA: Rent allowance\n• 80G: Donations\nWhich deduction would you like to know more about?',
            'itr': 'ITR stands for Income Tax Return. You need to file it every year to declare your income and taxes paid. I can guide you through the steps or help you choose the right ITR form.',
            'due date': 'The due date for filing ITR for individuals is usually July 31st of the assessment year. Extensions may apply for certain cases.',
            'refund': 'Tax refund is the excess tax paid that you can claim back. You can track your refund status in the Refund History section.',
            'pan': 'PAN (Permanent Account Number) is a unique identifier for taxpayers in India. It is mandatory for filing taxes and financial transactions.',
            'audit': 'Tax audit is required if your business turnover exceeds ₹1 crore (or ₹50 lakh for professionals). I can help you understand audit requirements.',
            'advance tax': 'Advance tax is paid in installments if your tax liability exceeds ₹10,000 in a year. It helps avoid interest penalties.',
            'thank': 'You\'re welcome! Feel free to ask if you have more tax-related questions.',
            'bye': 'Goodbye! Remember to file your ITR before the deadline. Come back if you need more help!'
        };
        
        const lowerMessage = message.toLowerCase();
        
        // Check for exact matches first
        for (const [key, response] of Object.entries(responses)) {
            if (lowerMessage.includes(key)) {
                return response;
            }
        }
        
        // If we reach here, it's a non-matching question. Attempt a web knowledge lookup
        // if message is extremely short / ambiguous, ask for a bit more detail before looking up
        if (message.length <= 3) {
            return "Could you provide a bit more detail so I can look up the best answer? For example: 'How is long-term capital gains taxed in India?'.";
        }

        try {
            const resp = await fetch(`/api/knowledge?q=${encodeURIComponent(message)}`);
            if (resp.ok) {
                const data = await resp.json();
                if (data && (data.source === 'ddg' || data.source === 'wikipedia') && data.text) {
                    const full = data.text;

                    // Lightweight synthesis: extract sentences, prioritize those containing query keywords
                    const sentences = full.match(/[^.!?]+[.!?]?/g) || [full];
                    // normalize and get keywords from message (remove small words)
                    const kw = message.toLowerCase().split(/\W+/).filter(w => w.length > 3);

                    // score sentences by keyword matches and position
                    const scored = sentences.map((s, idx) => {
                        const sl = s.toLowerCase();
                        let score = Math.max(0, 10 - idx); // prefer earlier sentences
                        kw.forEach(k => { if (sl.includes(k)) score += 5; });
                        return { s: s.trim(), score };
                    });

                    scored.sort((a,b) => b.score - a.score);
                    // take top 3 unique sentences for concise answer
                    const picked = [];
                    const seen = new Set();
                    for (let i=0;i<scored.length && picked.length < 3;i++) {
                        const t = scored[i].s.replace(/\s+/g,' ');
                        if (!seen.has(t) && t.length > 20) { seen.add(t); picked.push(t); }
                    }
                    // Fallback: use first sentence(s)
                    if (picked.length === 0) {
                        picked.push((sentences[0] || full).trim());
                    }

                    const concise = picked[0];

                    // Build a crafted detailed answer: concise intro + supporting bullets + suggestion
                    const support = picked.slice(1);
                    let detailed = concise;
                    if (support.length) {
                        detailed += '\n\nDetails:\n';
                        support.forEach(s => { detailed += `• ${s}\n`; });
                    }
                    // Append a short actionable suggestion when possible
                    detailed += '\nFor specific steps or calculations, provide relevant details (income, dates, amounts) and I can compute or guide you through them.';

                    return { text: concise, full: detailed, source: data.source, url: data.url };
                }
                if (data && data.source === 'none') {
                    return "I couldn't find a direct answer on the web. Could you provide more details or try a different phrasing?";
                }
            }
        } catch (e) {
            console.warn('Knowledge lookup failed:', e);
        }

        return "I understand you're asking about taxes. For more specific assistance, please provide details about:\n• Your income range\n• Current investments\n• Specific deductions you're considering\nOr ask about: Section 80C, HRA, Old vs New regime, Form-16, etc.";
    }
}

// Initialize TaxBot and expose askQuestion for voice
let taxBotInstance;
function askQuestion(q) {
    if (taxBotInstance) {
        taxBotInstance.userInput.value = q;
        taxBotInstance.sendMessage();
    }
}
document.addEventListener('DOMContentLoaded', () => {
    taxBotInstance = new TaxBot();
    window.askQuestion = askQuestion;
});