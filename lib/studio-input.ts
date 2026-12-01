import { readFormData, readJson } from './request';
import { combineStudySources, MAX_STUDY_FILES_BYTES, MAX_STUDY_REQUEST_BYTES, StudyFileInputError, assertStudyFileCount } from './study-files';
import { extractPowerPointText, validatePresentationFileMetadata } from './pptx';
import { extractPdfText, validatePdfFileMetadata } from './pdf';

export async function parseStudioInput(request: Request): Promise<unknown> {
  if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('multipart/form-data')) {
    return readJson(request);
  }

  const form = await readFormData(request, MAX_STUDY_REQUEST_BYTES);
  const currentFiles = form.getAll('studyFiles');
  const rawFiles = currentFiles.length ? currentFiles : form.getAll('presentations');
  assertStudyFileCount(rawFiles.length);
  if (rawFiles.some((entry) => !(entry instanceof File))) {
    throw new StudyFileInputError('Each study file must be a .pptx or .pdf document.');
  }

  const files = rawFiles as File[];
  const sources: { filename: string; text: string }[] = [];
  for (const file of files) {
    const isPdf = file.name.toLowerCase().endsWith('.pdf');
    if (isPdf) validatePdfFileMetadata(file);
    else validatePresentationFileMetadata(file);
  }
  const totalFileBytes = files.reduce((total, file) => total + file.size, 0);
  if (totalFileBytes > MAX_STUDY_FILES_BYTES) {
    throw new StudyFileInputError('The combined study files exceed the 4 MB upload limit.');
  }

  for (const file of files) {
    const isPdf = file.name.toLowerCase().endsWith('.pdf');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = isPdf ? await extractPdfText(bytes) : extractPowerPointText(bytes);
    sources.push({ filename: file.name, text });
  }

  return {
    title: form.get('title'),
    sourceText: combineStudySources(sources, String(form.get('sourceText') || '')),
    type: form.get('type'),
    count: Number(form.get('count')),
    difficulty: form.get('difficulty'),
  };
}
