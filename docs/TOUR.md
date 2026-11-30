# A tour of Build With Agent

**English** · [Bahasa Indonesia](TUR.md) · [Back to the README](../README.md)

BWA from start to finish, with one sample project: **Pinjam Buku**, a school library lending app. Every picture shows the general edition. The project, names and content are made up. The app's interface is in Indonesian; the captions explain each screen in English.

The pictures are made by `node scripts/tour-screenshots.mjs`, so they can be taken again whenever BWA's screens change.

## Contents

1. [Getting started](#1-getting-started)
2. [Idea](#2-idea)
3. [Feature map](#3-feature-map)
4. [Choosing a path](#4-choosing-a-path)
5. [Tasks for a coding agent](#5-tasks-for-a-coding-agent)
6. [PRD](#6-prd)
7. [Website](#7-website)
8. [BWADesain](#8-bwadesain)
9. [Importing a PRD or brief](#9-importing-a-prd-or-brief)
10. [Projects and settings](#10-projects-and-settings)

## 1. Getting started

![The BWA home page in the general edition: the title, the idea box, and a green "AI assistant ready" light](home-umum.jpg)

The home page. Write your idea in one sentence, attach a PRD or brief you already have, or start from a design. The light at the top right shows that your AI assistant is ready.

![The "Hubungkan asisten AI" guide with four steps: install the app, sign in, connect, start a conversation](tur/02-panduan.jpg)

The first time, BWA shows a guide to connect your own Claude or Codex. Steps BWA can check tick themselves off.

## 2. Idea

![The Idea stage: the idea card on the left, four directions and user choices on the right](tur/03-ide.jpg)

Agent 1 turns your sentence into directions and choices you click: users, platform, features, technology and the scope of the first release. Anything you leave out, Agent 1 picks.

## 3. Feature map

![The feature map: the product, five modules, features and integrations laid out as a diagram, with the brief summarised on the right](tur/04-peta-fitur.jpg)

Agent 1 sums your picks up as a brief, then Agent 2 maps the features: product, modules, features, integrations and their dependencies ("Peta fitur"). Edit it like a diagram: add, move or connect nodes.

![The "Edit brief" dialog with product name, problem, solution, users, platform and tech stack](tur/05-brief.jpg)

The brief stays editable. Agent 3 and the coding agents read it, including the tech stack used to build the tasks.

## 4. Choosing a path

![The "Mau diapakan idenya?" dialog with three paths: coding agent, PRD and website](tur/06-jalur.jpg)

One feature map, three paths: split into tasks for a coding agent, written up as a PRD, or made into a website. The other paths stay open, and before tasks or a website you can design the screens first.

## 5. Tasks for a coding agent

![The task board: 4 of 15 done, the queued and in-progress columns, and agent activity on the right](tur/07-task.jpg)

Agent 3 splits the work into ordered tasks. Claude Code, Codex or another connected agent takes a task, builds it in your repository and ticks it off. Progress and activity update live.

![The drawer of task T07: phase, kind, priority, time estimate, description, acceptance criteria and a hint for the agent](tur/08-laci-task.jpg)

Open a task to read or change it: acceptance criteria, a hint for the agent, and the tasks it waits for.

## 6. PRD

![The Pinjam Buku PRD with a table of contents on the left and the document preview on the right](tur/09-prd.jpg)

The PRD path writes a complete Product Requirements Document in one Markdown file: goals, personas, user stories, requirements, release plan and risks, ready to download or paste into GitHub or Notion.

## 7. Website

![The Website screen: the side panel on the left, the library website preview on the right](tur/10-website.jpg)

Your assistant builds a static website (HTML, CSS, JavaScript) that works without the internet. BWA previews it at phone, tablet or desktop size.

![Revise mode: the website's heading is selected and a change request is typed in the side panel](tur/11-revisi.jpg)

Choose **Revisi** (revise), click the part to change, and write what you want. Double-click text to edit it directly. Every change is saved as a version you can undo.

## 8. BWADesain

![The BWADesain canvas: layers on the left, three app screens in the middle, properties on the right, the AI request box at the bottom](tur/12-desain.jpg)

A Figma-like design canvas inside BWA: screens, components, colour variables and auto layout. Draw it yourself, or ask the AI in the box below the canvas.

![Play mode: the Katalog screen in a phone frame](tur/13-putar.jpg)

**Putar** (play) runs the prototype. Click a linked part to move between screens.

![The design audit panel over the canvas: no findings](tur/14-audit.jpg)

**Audit desain** checks text contrast, touch target size, text that is too small and lines that are too long. The screens can then become tasks or a website, or be exported to PNG, SVG and PDF.

## 9. Importing a PRD or brief

![The "your document has been assessed" dialog: four of six points covered, suggesting to start at the feature map](tur/15-impor.jpg)

Already have a document? Drop it on the idea box. Agent 1 checks what it covers and suggests where to start, so you skip the steps your document already answers.

## 10. Projects and settings

![Riwayat, the project list, with three projects and their progress](tur/16-riwayat.jpg)

Riwayat (history) keeps every project with its stage and progress.

![Settings, AI assistant section: Claude ready and connected, Codex not yet](tur/17-pengaturan.jpg)

In Pengaturan (settings) you see which assistants are connected, set how they work, and choose where websites are saved.
