'use client';

import { useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { createSupabaseBrowserClient } from '@/lib/supabase-browser';

type Question = { question: string; options: string[]; correctAnswer: string; explanation: string };

export default function QuizPanel({ quizId, questions }: { quizId: string; questions: Question[] }) {
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const score = questions.reduce((total, question, index) => total + (answers[index] === question.correctAnswer ? 1 : 0), 0);

  function reset() { setAnswers({}); setSubmitted(false); }

  async function submit() {
    setSaving(true);
    setError('');
    try {
      const client = createSupabaseBrowserClient();
      const { data: { user }, error: authError } = await client.auth.getUser();
      if (authError || !user) throw new Error('Sign in again to save this quiz result.');
      const { error: saveError } = await client.from('quiz_attempts').insert({
        quiz_id: quizId,
        user_id: user.id,
        score,
        total: questions.length,
        answers: questions.map((question, index) => ({ selected: answers[index], correct: question.correctAnswer })),
      });
      if (saveError) throw new Error('Your result could not be saved. Please try submitting again.');
      setSubmitted(true);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Your result could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  return <section className="card p-6 mt-6">
    <h2 className="text-xl">Practice quiz</h2>
    {questions.map((item, index) => <fieldset className="mt-5" key={`${index}-${item.question}`}>
      <legend className="font-semibold">{index + 1}. {item.question}</legend>
      <div className="grid gap-2 mt-3">
        {item.options.map(option => <label key={option} className="flex items-start gap-2 rounded-xl bg-paper p-3 text-sm cursor-pointer">
          <input type="radio" name={`quiz-${index}`} value={option} checked={answers[index] === option} disabled={submitted}
            onChange={() => setAnswers(current => ({ ...current, [index]: option }))} />
          <span>{option}</span>
        </label>)}
      </div>
      {submitted && <p className={`mt-2 text-sm ${answers[index] === item.correctAnswer ? 'text-green-700' : 'text-red-700'}`}>
        {answers[index] === item.correctAnswer ? 'Correct.' : `Correct answer: ${item.correctAnswer}.`} {item.explanation}
      </p>}
    </fieldset>)}
    {submitted ? <div className="mt-6 flex items-center justify-between gap-3">
      <p className="font-semibold" role="status">Result: {score} / {questions.length}</p>
      <button className="btn bg-white border border-line" onClick={reset}><RotateCcw className="inline mr-2" size={16}/>Try again</button>
    </div> : <div className="mt-6 flex items-center justify-between gap-3">
      <p className="muted text-sm">{Object.keys(answers).length} / {questions.length} answered</p>
      <button className="btn primary" disabled={saving || Object.keys(answers).length !== questions.length || questions.length === 0}
        onClick={submit}><Check className="inline mr-2" size={16}/>{saving ? 'Saving result…' : 'Submit quiz'}</button>
    </div>}
    {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
  </section>;
}
