import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import { WebsimSocket, useQuery } from '@websim/use-query';
import { format, formatDistanceToNow } from 'date-fns';

// --- Database Setup ---
const room = new WebsimSocket({
  schema: {
    // This schema allows one application per user, keyed by their user ID.
    applicants_v1: {
      id: "uuid", // Primary key, will be set to applicant's user_id
      username: "text",
      application_date: "timestamptz",
      portfolio_url: "text",
      code_repository_url: "text",
      status: "text", // "pending", "accepted", "declined"
      rejection_timestamp: "timestamptz",
    },
    analysis_reports_v1: {
      id: "uuid", // Auto-generated
      applicant_user_id: "uuid",
      report: "jsonb",
      created_at: "timestamptz",
    }
  },
});

// --- Helper Functions & Components ---

const retry = async (fn, retries = 3, delay = 1000) => {
  for (let i = 0; i < retries; i++) {
    try {
      return await fn();
    } catch (error) {
      if (i === retries - 1) throw error;
      console.warn(`Attempt ${i + 1} failed. Retrying in ${delay * Math.pow(2, i)}ms...`, error);
      await new Promise(res => setTimeout(res, delay * Math.pow(2, i)));
    }
  }
};

const Spinner = () => (
  <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
  </svg>
);

const UserAvatar = ({ username }) => (
    <img src={`https://images.websim.com/avatar/${username}`} alt={username} className="h-8 w-8 rounded-full" />
);

// --- Core Application Components ---

function Header({ user, teamLead }) {
    const isTeamLead = user && teamLead && user.id === teamLead.id;
    return (
        <header className="bg-gray-900 p-4 flex justify-between items-center border-b border-gray-700">
            <div>
                <h1 className="text-xl font-bold text-white">Centural Creators</h1>
                <p className="text-sm text-gray-400">{isTeamLead ? `Welcome, Team Lead @${teamLead.username}` : "Applicant Portal"}</p>
            </div>
            {user && (
                <div className="flex items-center gap-2">
                    <span className="text-gray-300">@{user.username}</span>
                    <UserAvatar username={user.username} />
                </div>
            )}
        </header>
    );
}

function ApplicationForm({ user, existingApplication, setSubmissionMessage }) {
    const [portfolioUrl, setPortfolioUrl] = useState('');
    const [repoUrl, setRepoUrl] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setIsSubmitting(true);
        setSubmissionMessage('');
        try {
            await room.collection('applicants_v1').upsert({
                id: user.id,
                username: user.username,
                application_date: new Date().toISOString(),
                portfolio_url: portfolioUrl,
                code_repository_url: repoUrl,
                status: 'pending',
                rejection_timestamp: null,
            });
            setSubmissionMessage('Application submitted successfully!');
        } catch (error) {
            console.error("Error submitting application:", error);
            setSubmissionMessage('An error occurred. Please try again.');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="p-8">
            <h2 className="text-2xl font-bold mb-4">Apply to Join Centural Creators</h2>
            <form onSubmit={handleSubmit} className="space-y-4 max-w-lg">
                <div>
                    <label htmlFor="portfolio" className="block text-sm font-medium text-gray-300">Portfolio URL</label>
                    <input type="url" id="portfolio" value={portfolioUrl} onChange={e => setPortfolioUrl(e.target.value)} required className="mt-1 block w-full bg-gray-700 border-gray-600 rounded-md shadow-sm text-white focus:ring-indigo-500 focus:border-indigo-500"/>
                </div>
                <div>
                    <label htmlFor="repository" className="block text-sm font-medium text-gray-300">Code Repository URL (e.g., GitHub)</label>
                    <input type="url" id="repository" value={repoUrl} onChange={e => setRepoUrl(e.target.value)} required className="mt-1 block w-full bg-gray-700 border-gray-600 rounded-md shadow-sm text-white focus:ring-indigo-500 focus:border-indigo-500"/>
                </div>
                <button type="submit" disabled={isSubmitting} className="inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-50">
                    {isSubmitting && <Spinner />}
                    Submit Application
                </button>
            </form>
        </div>
    );
}

function ApplicationStatus({ application }) {
    const canReapply = () => {
        if (application.status !== 'declined' || !application.rejection_timestamp) return false;
        const twoWeeks = 14 * 24 * 60 * 60 * 1000;
        return new Date() - new Date(application.rejection_timestamp) > twoWeeks;
    };
    
    if (canReapply()) {
        return <div className="p-8"><p className="text-yellow-400">Your previous application was declined. You are now eligible to reapply.</p></div>
    }

    return (
        <div className="p-8">
            <h2 className="text-2xl font-bold mb-4">Your Application Status</h2>
            <p className="text-lg">Status: 
                <span className={`font-semibold ml-2 ${
                    application.status === 'pending' ? 'text-yellow-400' :
                    application.status === 'accepted' ? 'text-green-400' : 'text-red-400'
                }`}>
                    {application.status.charAt(0).toUpperCase() + application.status.slice(1)}
                </span>
            </p>
            <p className="text-gray-400 mt-2">Submitted {formatDistanceToNow(new Date(application.application_date))} ago.</p>
            {application.status === 'declined' && application.rejection_timestamp && (
                 <p className="text-gray-400 mt-1">You can reapply in {formatDistanceToNow(new Date(application.rejection_timestamp).getTime() + 14 * 24 * 60 * 60 * 1000, { addSuffix: true })}.</p>
            )}
            {application.status === 'accepted' && (
                <p className="text-green-400 mt-4 font-bold">Congratulations! Welcome to the team.</p>
            )}
        </div>
    );
}

function ApplicantView({ user }) {
    const { data: applications, loading } = useQuery(room.collection('applicants_v1').filter({ id: user.id }));
    const [submissionMessage, setSubmissionMessage] = useState('');
    
    const application = applications && applications[0];

    if (loading) {
        return <div className="p-8"><Spinner /> Loading application status...</div>;
    }

    const showForm = !application || (application.status === 'declined' && new Date() - new Date(application.rejection_timestamp) > 14 * 24 * 60 * 60 * 1000);

    return (
        <div>
            {submissionMessage && <div className="bg-green-500 text-white p-4 text-center">{submissionMessage}</div>}
            {showForm ? <ApplicationForm user={user} setSubmissionMessage={setSubmissionMessage} /> : <ApplicationStatus application={application} />}
        </div>
    );
}


function AIAnalysisSection({ applicant, report }) {
    const [isLoading, setIsLoading] = useState(false);
    const [progress, setProgress] = useState(0);
    const [interimReports, setInterimReports] = useState([]);
    const [finalReport, setFinalReport] = useState(report?.report || null);
    const [error, setError] = useState(null);

    const runAIAnalysis = async () => {
        setIsLoading(true);
        setError(null);
        setInterimReports([]);
        setFinalReport(null);
        setProgress(0);

        try {
            // 1. Data Retrieval (Simulated: assumes API exists to get projects)
            // In a real scenario, this would be a paginated call.
            console.log(`Fetching up to 50 projects for ${applicant.username}...`);
            const projectsResponse = await window.websim.api.users.getUserProjects({user: applicant.username, first: 50, posted: true });
            const projects = projectsResponse.projects.data.map(p => ({
                id: p.project.id,
                title: p.project.title,
                description: p.project.description,
                url: `https://websim.com/p/${p.project.id}`
            }));

            if (projects.length === 0) {
                setError("No public projects found for this applicant.");
                setIsLoading(false);
                return;
            }

            const chunks = [];
            for (let i = 0; i < projects.length; i += 5) {
                chunks.push(projects.slice(i, i + 5));
            }

            // 2. Chunk Analysis
            const allInterimReports = [];
            for (let i = 0; i < chunks.length; i++) {
                const chunk = chunks[i];
                const projectDetails = chunk.map((p, idx) => `Project ${idx+1}: ID=${p.id}, Title="${p.title}", Description="${p.description}"`).join('\n');
                
                const interimPrompt = {
                    messages: [
                        { role: 'system', content: `You are an expert talent evaluator for "Centural Creators". Analyze a batch of 5 projects from an applicant based on the provided data. Rate them from 1-10 on Creativity, Technical Skill, Prompt Engineering Ability, and Collaboration Potential. Respond ONLY with a JSON object following this schema: {"projects_analyzed": [string], "scores": {"creativity": {"score": number, "justification": string},"technical_skill": {"score": number, "justification": string},"prompt_engineering": {"score": number, "justification": string},"collaboration_potential": {"score": number, "justification": string}}, "observations": string}` },
                        { role: 'user', content: `Analyze these projects by ${applicant.username}:\n${projectDetails}` }
                    ],
                    json: true,
                };

                const completion = await retry(() => websim.chat.completions.create(interimPrompt));
                const interimReport = JSON.parse(completion.content);
                allInterimReports.push(interimReport);
                setInterimReports(prev => [...prev, interimReport]);
                setProgress(((i + 1) / chunks.length) * 100);
            }

            // 3. Final Report Generation
            const finalPrompt = {
                messages: [
                    { role: 'system', content: `You are an expert talent evaluator. Synthesize these interim reports into a single, comprehensive final report. Provide overall scores, strengths, weaknesses, a recommendation ("Accept", "Decline", or "Further Review"), and a confidence level (0-100). Respond ONLY with JSON: {"applicant_username": string, "overall_assessment": {"creativity": {"score": number, "summary": string}, "technical_skill": {"score": number, "summary": string}, "prompt_engineering": {"score": number, "summary": string}, "collaboration_potential": {"score": number, "summary": string}}, "strengths": string, "weaknesses": string, "recommendation": string, "confidence_level": number}` },
                    { role: 'user', content: `Generate a final report for ${applicant.username} based on these reports:\n${JSON.stringify(allInterimReports, null, 2)}` }
                ],
                json: true,
            };
            const finalCompletion = await retry(() => websim.chat.completions.create(finalPrompt));
            const generatedFinalReport = JSON.parse(finalCompletion.content);
            setFinalReport(generatedFinalReport);
            
            // 4. Save report to database
            await room.collection('analysis_reports_v1').upsert({
                id: applicant.id, // Use applicant ID to ensure one report per applicant
                applicant_user_id: applicant.id,
                report: generatedFinalReport,
                created_at: new Date().toISOString()
            });

        } catch (err) {
            console.error("AI Analysis Error:", err);
            setError("Failed to complete AI analysis. " + err.message);
        } finally {
            setIsLoading(false);
        }
    };
    
    return (
        <div className="mt-6">
            <h3 className="text-lg font-medium text-white">AI Analysis</h3>
            {error && <div className="bg-red-900 border border-red-500 text-red-200 p-3 rounded-md mt-2">{error}</div>}
            
            {isLoading && (
                 <div className="w-full bg-gray-700 rounded-full h-2.5 mt-4">
                     <div className="bg-indigo-600 h-2.5 rounded-full" style={{ width: `${progress}%` }}></div>
                     <p className="text-sm text-gray-300 mt-1">Analyzing... {Math.round(progress)}% complete</p>
                 </div>
            )}
            
            {!finalReport && !isLoading && (
                <button onClick={runAIAnalysis} className="mt-2 inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500">
                    Run AI Analysis
                </button>
            )}

            {finalReport && (
                <div className="mt-4 p-4 bg-gray-800 rounded-lg border border-gray-700 space-y-4">
                    <div className="flex justify-between items-start">
                         <h4 className="font-bold text-xl text-indigo-400">Final Report</h4>
                         <button onClick={runAIAnalysis} disabled={isLoading} className="text-sm text-indigo-400 hover:text-indigo-300 disabled:opacity-50">
                             {isLoading ? <Spinner/> : 'Re-run Analysis'}
                         </button>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {Object.entries(finalReport.overall_assessment).map(([key, value]) => (
                            <div key={key} className="bg-gray-700 p-3 rounded-md">
                                <p className="font-semibold capitalize text-white">{key.replace('_', ' ')}: <span className="text-indigo-300">{value.score}/10</span></p>
                                <p className="text-sm text-gray-300 mt-1">{value.summary}</p>
                            </div>
                        ))}
                    </div>

                    <div>
                        <p><span className="font-semibold text-white">Strengths:</span> <span className="text-gray-300">{finalReport.strengths}</span></p>
                        <p><span className="font-semibold text-white">Weaknesses:</span> <span className="text-gray-300">{finalReport.weaknesses}</span></p>
                    </div>

                    <div className={`p-3 rounded-md font-bold text-center text-lg ${
                        finalReport.recommendation === 'Accept' ? 'bg-green-800 text-green-200' :
                        finalReport.recommendation === 'Decline' ? 'bg-red-800 text-red-200' : 'bg-yellow-800 text-yellow-200'
                    }`}>
                        Recommendation: {finalReport.recommendation} (Confidence: {finalReport.confidence_level}%)
                    </div>
                </div>
            )}

            {interimReports.length > 0 && (
                <div className="mt-4">
                    <h4 className="font-semibold text-gray-300">Interim Reports:</h4>
                    <div className="space-y-2 mt-2 max-h-60 overflow-y-auto p-2 bg-gray-900 rounded-md">
                        {interimReports.map((report, index) => (
                            <div key={index} className="text-sm p-2 bg-gray-800 rounded">
                                <p className="font-bold">Chunk {index + 1}:</p>
                                <p className="text-gray-400">{report.observations}</p>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

function ApplicantDetailsModal({ applicant, onClose, onDecision }) {
    const {data: reports} = useQuery(room.collection('analysis_reports_v1').filter({ applicant_user_id: applicant.id }));
    const report = reports?.[0];

    return (
        <div className="modal-overlay flex items-center justify-center p-4">
            <div className="bg-gray-800 rounded-lg shadow-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto border border-gray-600">
                <div className="p-6">
                    <div className="flex justify-between items-start">
                        <div>
                            <div className="flex items-center gap-3">
                                <UserAvatar username={applicant.username} />
                                <h2 className="text-2xl font-bold text-white">@{applicant.username}</h2>
                            </div>
                            <p className="text-sm text-gray-400 mt-1">Applied: {format(new Date(applicant.application_date), 'PPP')}</p>
                        </div>
                        <button onClick={onClose} className="text-gray-400 hover:text-white">&times;</button>
                    </div>
                    
                    <div className="mt-4 space-y-2">
                        <p><span className="font-semibold">Portfolio:</span> <a href={applicant.portfolio_url} target="_blank" rel="noopener noreferrer" className="text-indigo-400 hover:underline">{applicant.portfolio_url}</a></p>
                        <p><span className="font-semibold">Repository:</span> <a href={applicant.code_repository_url} target="_blank" rel="noopener noreferrer" className="text-indigo-400 hover:underline">{applicant.code_repository_url}</a></p>
                    </div>

                    <AIAnalysisSection applicant={applicant} report={report} />

                </div>
                <div className="bg-gray-900 px-6 py-4 flex justify-end gap-3">
                    <button onClick={() => onDecision(applicant, 'declined')} className="px-4 py-2 bg-red-600 text-white text-sm font-medium rounded-md hover:bg-red-700">Decline</button>
                    <button onClick={() => onDecision(applicant, 'accepted')} className="px-4 py-2 bg-green-600 text-white text-sm font-medium rounded-md hover:bg-green-700">Accept</button>
                </div>
            </div>
        </div>
    );
}

function ApplicantTable({ title, applicants, onSelectApplicant, sortConfig, setSortConfig }) {
    const sortedApplicants = useMemo(() => {
        let sortableItems = [...applicants];
        if (sortConfig !== null) {
            sortableItems.sort((a, b) => {
                if (a[sortConfig.key] < b[sortConfig.key]) {
                    return sortConfig.direction === 'ascending' ? -1 : 1;
                }
                if (a[sortConfig.key] > b[sortConfig.key]) {
                    return sortConfig.direction === 'ascending' ? 1 : -1;
                }
                return 0;
            });
        }
        return sortableItems;
    }, [applicants, sortConfig]);

    const requestSort = (key) => {
        let direction = 'ascending';
        if (sortConfig && sortConfig.key === key && sortConfig.direction === 'ascending') {
            direction = 'descending';
        }
        setSortConfig({ key, direction });
    };

    const SortableHeader = ({ field, label }) => (
        <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-300 uppercase tracking-wider">
            <button onClick={() => requestSort(field)} className="flex items-center gap-1">
                {label}
                {sortConfig?.key === field ? (sortConfig.direction === 'ascending' ? '▲' : '▼') : '↕'}
            </button>
        </th>
    );

    return (
        <div>
            <h3 className="text-xl font-semibold mb-4">{title} ({applicants.length})</h3>
            <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-700">
                    <thead className="bg-gray-800">
                        <tr>
                            <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-300 uppercase tracking-wider">Applicant</th>
                            <SortableHeader field="application_date" label="Application Date" />
                            <th scope="col" className="relative px-6 py-3"><span className="sr-only">View</span></th>
                        </tr>
                    </thead>
                    <tbody className="bg-gray-900 divide-y divide-gray-700">
                        {sortedApplicants.map(applicant => (
                            <tr key={applicant.id} className="hover:bg-gray-800">
                                <td className="px-6 py-4 whitespace-nowrap">
                                    <div className="flex items-center">
                                        <UserAvatar username={applicant.username} />
                                        <div className="ml-4">
                                            <div className="text-sm font-medium text-white">@{applicant.username}</div>
                                        </div>
                                    </div>
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-300">{format(new Date(applicant.application_date), 'PPP')}</td>
                                <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                                    <button onClick={() => onSelectApplicant(applicant)} className="text-indigo-400 hover:text-indigo-300">View Details</button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                 {applicants.length === 0 && <p className="text-center py-8 text-gray-500">No applicants in this category.</p>}
            </div>
        </div>
    );
}

function AdminPanel() {
    const { data: applicants, loading } = useQuery(room.collection('applicants_v1'));
    const [activeTab, setActiveTab] = useState('pending');
    const [selectedApplicant, setSelectedApplicant] = useState(null);
    const [sortConfig, setSortConfig] = useState({ key: 'application_date', direction: 'descending' });

    const handleDecision = async (applicant, decision) => {
        const update = {
            id: applicant.id,
            status: decision,
            rejection_timestamp: decision === 'declined' ? new Date().toISOString() : null,
        };
        await room.collection('applicants_v1').upsert(update);
        setSelectedApplicant(null);
    };

    const filteredApplicants = useMemo(() => {
        if (!applicants) return { pending: [], accepted: [], declined: [] };
        return applicants.reduce((acc, curr) => {
            (acc[curr.status] = acc[curr.status] || []).push(curr);
            return acc;
        }, {});
    }, [applicants]);

    if (loading) {
        return <div className="p-8"><Spinner /> Loading applicants...</div>;
    }

    const tabs = [
        { name: 'Pending', status: 'pending' },
        { name: 'Team Members', status: 'accepted' },
        { name: 'Declined', status: 'declined' },
    ];

    return (
        <div className="p-8">
            <h2 className="text-3xl font-bold mb-6">Admin Dashboard</h2>
            <div className="border-b border-gray-700 mb-6">
                <nav className="-mb-px flex space-x-8">
                    {tabs.map(tab => (
                        <button key={tab.name} onClick={() => setActiveTab(tab.status)}
                            className={`${activeTab === tab.status ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-gray-400 hover:text-gray-200 hover:border-gray-500'}
                            whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm`}>
                            {tab.name} ({filteredApplicants[tab.status]?.length || 0})
                        </button>
                    ))}
                </nav>
            </div>
            
            <ApplicantTable 
                title={tabs.find(t=>t.status === activeTab).name}
                applicants={filteredApplicants[activeTab] || []} 
                onSelectApplicant={setSelectedApplicant}
                sortConfig={sortConfig}
                setSortConfig={setSortConfig}
            />

            {selectedApplicant && (
                <ApplicantDetailsModal 
                    applicant={selectedApplicant} 
                    onClose={() => setSelectedApplicant(null)}
                    onDecision={handleDecision}
                />
            )}
        </div>
    );
}

function App() {
    const [currentUser, setCurrentUser] = useState(null);
    const [teamLead, setTeamLead] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        Promise.all([
            window.websim.getCurrentUser(),
            window.websim.getCreator()
        ]).then(([user, creator]) => {
            setCurrentUser(user);
            // The prompt states "@api is the Team Lead". We'll assume the project creator is this lead.
            setTeamLead(creator);
            setLoading(false);
        }).catch(err => {
            console.error("Error fetching user data:", err);
            setLoading(false);
        });
    }, []);

    if (loading) {
        return <div className="h-screen w-full flex items-center justify-center"><Spinner /></div>;
    }

    const isTeamLead = currentUser && teamLead && currentUser.id === teamLead.id;

    return (
        <div className="min-h-screen bg-gray-900 text-gray-100">
            <Header user={currentUser} teamLead={teamLead} />
            <main>
                {isTeamLead ? <AdminPanel /> : (currentUser ? <ApplicantView user={currentUser} /> : <div className="p-8 text-center text-gray-400">Please log in to apply.</div>)}
            </main>
        </div>
    );
}

const root = createRoot(document.getElementById('root'));
root.render(<App />);

